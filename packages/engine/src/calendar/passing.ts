/**
 * What comes due as days go by (Rules Reference, Sections 11, 12 and 15). Everything is counted
 * from the day it was last counted to, never from how far the clock goes at once, so ten days one
 * at a time come to the same as ten days together.
 */
import { bestOf, plusses, raisesOver, rollTrait, type Plus } from '../combat/roll.ts';
import type { Roller, TraitRoll, TypedRoll } from '../combat/roll.ts';
import { painOf, type PlayProfile, type PlayState } from '../combat/state.ts';
import { FightError } from '../combat/table.ts';
import type { Trait } from '../dice.ts';
import { phasesIn, type Station } from './astronomy.ts';
import { addDays, DAY, monthOf, monthText, wallMs } from './dates.ts';

/** Whole days from one date to another. */
export const daysBetween = (from: string, to: string): number =>
	Math.round((wallMs(to) - wallMs(from)) / DAY);

/** December, January and February: no grazing, and the stores feed the community. */
export const isWinter = (date: string): boolean => ['12', '01', '02'].includes(date.slice(5, 7));
/** The winter days after `from`, up to and including `to`. */
export function winterDays(from: string, to: string): number {
	let n = 0;
	for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (isWinter(d)) n++;
	return n;
}

// ---- natural healing -------------------------------------------------------------------

/** How a body mends by itself. */
export interface Mending {
	/** Days from one roll to the next; undefined for what does not mend so. */
	every?: number;
	/** Rolls at each of those times. */
	times: number;
	mods: Plus[];
	notes: string[];
}
const EVERY_DAY = ['regeneration-slow', 'stitchin', 'autodoc'];
const MANY_A_DAY = ['improved-stitchin', 'regeneration-fast'];
/** By the ids of everything on the sheet: its Edges, abilities, implants and Hindrances. */
export function mendingOf(ids: readonly string[]): Mending {
	const has = (id: string) => ids.includes(id);
	const mods: Plus[] = [
		...(has('fast-healer') ? [{ value: 2, reason: 'Fast Healer' }] : []),
		...(has('elderly') ? [{ value: -1, reason: 'Elderly' }] : [])
	];
	const notes = [
		...(has('stitchin') && !has('improved-stitchin')
			? ['Stitchin’: each roll costs a pound of meat']
			: [])
	];
	if (has('construct')) return { times: 0, mods, notes: ['A construct has to be repaired'] };
	if (has('cyborg')) return { times: 0, mods, notes: ['A cyborg does not heal naturally'] };
	if (ids.some((id) => MANY_A_DAY.some((m) => id.startsWith(m))))
		return { every: 1, times: 24, mods, notes };
	if (EVERY_DAY.some(has)) return { every: 1, times: 1, mods, notes };
	return { every: has('fast-healer') ? 3 : 5, times: 1, mods, notes };
}

export interface Patient {
	state: PlayState;
	profile: PlayProfile;
	die: Trait;
	mending: Mending;
	/** Healing is counted from this day. */
	from: string;
	to: string;
	/** Support, or whatever else the GM adds to every roll. */
	other?: Plus;
	/** Levels of Fatigue on a day. */
	fatigueOn: (date: string) => number;
}
export interface HealingRoll {
	date: string;
	roll: TraitRoll;
	mods: Plus[];
	total: number;
	crit: boolean;
	/** Wounds after it, and how many it took off; −1 when it made one more. */
	healed: number;
	wounds: number;
}
export interface Healing {
	rolls: HealingRoll[];
	wounds: number;
	/** A Critical Failure brought them down: a Vigor roll every 12 hours (SWADE p. 96). */
	dying: boolean;
	/** The day healing is counted from next; undefined once they are whole. */
	next?: string;
}

/**
 * A Vigor roll each time one is due, for as long as there is a Wound: a success heals one, a raise
 * two, a Critical Failure makes one more (SWADE p. 96). `thrown` are the dice there are, in order;
 * those still missing are thrown with `roller` and added to it.
 */
export function healOver(p: Patient, thrown: TraitRoll[], roller?: Roller): Healing {
	const { every, times } = p.mending;
	const rolls: HealingRoll[] = [];
	let { wounds } = p.state;
	let next = p.from;
	let dying = false;
	if (!every || p.state.dead) return { rolls, wounds, dying, ...(wounds ? { next } : {}) };
	for (let date = addDays(p.from, every); date <= p.to && !dying; date = addDays(date, every)) {
		next = date;
		for (let i = 0; i < times && wounds > 0 && !dying; i++) {
			const pain = painOf({ ...p.state, wounds, fatigue: p.fatigueOn(date) }, p.profile);
			const mods = [
				{ value: pain.wounds, reason: 'Wounds' },
				{ value: pain.fatigue, reason: 'Fatigue' },
				...p.mending.mods,
				...(p.other ? [p.other] : [])
			].filter((m) => m.value !== 0);
			let roll = thrown[rolls.length];
			if (!roll) {
				if (!roller) throw new FightError('Those dice have not been rolled yet.');
				roll = rollTrait(p.die, 1, p.profile.wildCard ? 6 : 0, roller);
				thrown[rolls.length] = roll;
			}
			const total = bestOf(roll) + plusses(mods);
			const healed = roll.crit
				? -1
				: total < 4
					? 0
					: Math.min(wounds, raisesOver(total, 4) > 0 ? 2 : 1);
			wounds -= healed;
			if (wounds > p.profile.maxWounds) {
				wounds = p.profile.maxWounds;
				dying = true;
			}
			rolls.push({ date, roll, mods, total, crit: roll.crit, healed, wounds });
		}
		if (!wounds) break;
	}
	return { rolls, wounds, dying, ...(wounds ? { next } : {}) };
}
/** Dice typed in place of one of the rolls. The later ones stay as they are. */
export const typeHealing = (p: Patient, roller: Roller, typed: TypedRoll): TraitRoll =>
	rollTrait(p.die, 1, p.profile.wildCard ? 6 : 0, roller, typed);

// ---- what comes due for a community ------------------------------------------------------

/** One thing that comes due on a community's sheet, in the order of its days. */
export type Due =
	| { kind: 'weeks'; date: string; weeks: number; winter: boolean }
	/** A new moon: the month begins, with its rolls. */
	| { kind: 'month'; date: string; label: string }
	/** `done` when the sheet has had this autumn's already. */
	| { kind: 'restock'; date: string; done?: boolean };

/** A month is named for where most of it falls. */
export const moonMonth = (newMoon: string): string => monthText(monthOf(addDays(newMoon, 14)));
/** Weeks go on the sheet so many at a time. */
const MOST_WEEKS = 10;

/**
 * After `from`, up to and including `to`. Weeks are counted on their own from `weeksFrom`, and the
 * day they are then counted to comes back with them.
 */
export function communityDues(
	station: Station,
	from: string,
	to: string,
	weeksFrom: string
): { dues: Due[]; weeksTo: string } {
	const days: Due[] = [];
	if (from < to)
		for (const p of phasesIn(station, addDays(from, 1), to))
			if (p.what === 'new') days.push({ kind: 'month', date: p.date, label: moonMonth(p.date) });
	for (let d = addDays(from, 1); d <= to; d = addDays(d, 1))
		if (d.endsWith('-10-31')) days.push({ kind: 'restock', date: d });
	let weeksTo = weeksFrom;
	for (let d = addDays(weeksFrom, 7); d <= to; d = addDays(d, 7)) {
		weeksTo = d;
		// By its middle day: most of the week is in winter, or it is not.
		days.push({ kind: 'weeks', date: d, weeks: 1, winter: isWinter(addDays(d, -3)) });
	}
	const order = { weeks: 0, restock: 1, month: 2 };
	days.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
	const dues: Due[] = [];
	for (const d of days) {
		const last = dues.at(-1);
		if (
			d.kind === 'weeks' &&
			last?.kind === 'weeks' &&
			last.winter === d.winter &&
			last.weeks < MOST_WEEKS
		)
			dues[dues.length - 1] = { ...d, weeks: last.weeks + 1 };
		else dues.push(d);
	}
	return { dues, weeksTo };
}
