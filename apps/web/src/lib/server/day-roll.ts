import { randomInt } from 'node:crypto';
import {
	BAND_RULES,
	dayText,
	FightError,
	formatTrait,
	isDate,
	painOf,
	plusText,
	rollText,
	rollVigor,
	RATIONS,
	vigorMods,
	WET,
	type Band,
	type CharacterDoc,
	type DayTerms,
	type Fighter,
	type Plus,
	type Rations,
	type Trait,
	type TraitRoll,
	type TypedRoll,
	type Wet
} from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { CharacterError, getCharacter, gmOnly, listCharacters } from './characters.ts';
import { transaction, type Db } from './db.ts';
import { getGroup } from './groups.ts';
import { record, rollOn, weatherOn, type Change } from './history.ts';
import { broughtBy, openFightOf, stateOf } from './play.ts';

/**
 * The Vigor roll at the end of a day of hard travel or heavy labor (Rules Reference, Section 12).
 * It waits, its dice thrown and saved, until the GM accepts it; then each failure is a level of
 * Fatigue. Deleting it, or undoing that step, takes back the levels it gave. Only the GM sees it.
 */
export interface Roller {
	id: string;
	name: string;
	/** What its roll was worked out on, so that it can be thrown again. */
	die: Trait;
	wildCard: boolean;
	mods: Plus[];
	/** Edges that the GM has to weigh. */
	notes: string[];
	roll: TraitRoll;
	total: number;
	failed: boolean;
	/** On acceptance: it gave a level of Fatigue, and that level Incapacitated them. */
	gave?: true;
	down?: true;
}
export interface DayRoll {
	terms: DayTerms;
	accepted: boolean;
	people: Roller[];
}

const chance = (sides: number) => randomInt(1, sides + 1);

/** What of their own counts on the roll. Being Distracted or the like is over by evening. */
function standing(db: Db, id: string, doc: CharacterDoc, band: Band) {
	const { profile, fighter } = broughtBy(doc);
	const state = stateOf(db, id, profile);
	const pain = painOf(state, profile);
	const own: Plus[] = [
		{ value: pain.wounds, reason: 'Wounds' },
		{ value: pain.fatigue, reason: 'Fatigue' },
		...traits(fighter, band)
	].filter((p) => p.value !== 0);
	const notes = fighter.traits.some((t) => t.id === 'soldier' || t.id === 'soldier-dlww')
		? ['Soldier: one free reroll']
		: [];
	return { profile, state, own, notes, die: fighter.attributes.vigor };
}
function traits(f: Fighter, band: Band): Plus[] {
	const { risk } = BAND_RULES[band];
	const has = (id: string) => f.traits.some((t) => t.id === id);
	const named = { cold: /cold|ice/i, heat: /heat|fire/i };
	/** An Edge or Hindrance against what wears people down that day. */
	const against = (id: string) =>
		risk !== undefined && f.traits.some((t) => t.id === id && named[risk].test(t.text ?? ''));
	return [
		...(has('anemic') ? [{ value: -2, reason: 'Anemic' }] : []),
		...(has('elderly') ? [{ value: -1, reason: 'Elderly' }] : []),
		...(against('environmental-resistance') ? [{ value: 4, reason: `resists ${risk}` }] : []),
		...(against('environmental-weakness') ? [{ value: -4, reason: `weak to ${risk}` }] : [])
	];
}

/** Who can be rolled for: every player character, or everyone in a group. */
export function whoRolls(
	db: Db,
	user: SessionUser,
	groupId: string | undefined,
	band: Band
): { id: string; name: string; die: string; own: string; notes: string[]; out?: string }[] {
	gmOnly(user);
	const members = groupId
		? new Set(getGroup(db, user, groupId).members.map((m) => m.characterId))
		: undefined;
	return listCharacters(db, user)
		.filter((c) => (members ? members.has(c.id) : c.doc.kind === 'pc'))
		.map((c) => {
			const s = standing(db, c.id, c.doc, band);
			const out = openFightOf(db, c.id)
				? 'in a fight'
				: s.state.dead
					? 'dead'
					: s.state.incapacitated
						? 'Incapacitated'
						: undefined;
			return {
				id: c.id,
				name: c.doc.name,
				die: formatTrait(s.die),
				own: plusText(s.own),
				notes: s.notes,
				...(out ? { out } : {})
			};
		});
}

export interface RollAsk {
	wet: string;
	rations: string;
	fought: boolean;
	people: { id: string; kit: boolean; other?: number; typed?: TypedRoll }[];
}
/** The rules code refuses in words for the GM. */
function told<T>(work: () => T): T {
	try {
		return work();
	} catch (err) {
		if (err instanceof FightError) throw new CharacterError(400, err.message);
		throw err;
	}
}
const day = (date: string): string => {
	if (!isDate(date)) throw new CharacterError(400, 'Give a date from 1900 to 2199.');
	return date;
};

export function rollDay(
	db: Db,
	user: SessionUser,
	date: string,
	ask: RollAsk,
	luck = chance
): void {
	gmOnly(user);
	day(date);
	if (!Object.hasOwn(WET, ask.wet) || !Object.hasOwn(RATIONS, ask.rations))
		throw new CharacterError(400, 'Say how wet they were and what they ate.');
	if (!ask.people.length) throw new CharacterError(400, 'Choose who rolls.');
	if (ask.people.length > 60) throw new CharacterError(400, 'That is too many at once.');
	const terms: DayTerms = {
		wet: ask.wet as Wet,
		rations: ask.rations as Rations,
		fought: ask.fought
	};
	transaction(db, () => {
		const weather = weatherOn(db, date);
		if (!weather) throw new CharacterError(409, 'Draw the weather for the day first.');
		if (rollOn(db, date))
			throw new CharacterError(409, 'The day has a roll already. Delete it to roll again.');
		const people = ask.people.map((p): Roller => {
			const { doc } = getCharacter(db, user, p.id);
			const s = standing(db, p.id, doc, weather.band);
			const other = p.other ?? 0;
			if (!Number.isInteger(other) || Math.abs(other) > 20)
				throw new CharacterError(400, 'Another modifier is a whole number from −20 to 20.');
			const mods = vigorMods(weather, terms, {
				kit: p.kit,
				own: [...s.own, ...(other ? [{ value: other, reason: 'other' }] : [])]
			});
			return {
				id: p.id,
				name: doc.name,
				die: s.die,
				wildCard: s.profile.wildCard,
				mods,
				notes: s.notes,
				...told(() => rollVigor(s.die, s.profile.wildCard, mods, luck, p.typed))
			};
		});
		record(db, user, `The day's Vigor roll for ${dayText(date)}`, [
			restsOn(db, date),
			{ key: `roll:${date}`, from: null, to: { terms, accepted: false, people } satisfies DayRoll }
		]);
	});
}

/** A roll goes with the weather it was made on, and does not come back onto any other. */
function restsOn(db: Db, date: string): Change {
	const weather = weatherOn(db, date) ?? null;
	return { key: `weather:${date}`, from: weather, to: weather, needs: true };
}

function waiting(db: Db, date: string): DayRoll {
	const roll = rollOn(db, day(date));
	if (!roll || roll.accepted)
		throw new CharacterError(409, 'There is no roll waiting. Load the page again.');
	return roll;
}
/** One of them rolls again, for a Benny or an Edge. */
export function rerollDay(
	db: Db,
	user: SessionUser,
	date: string,
	id: string,
	typed?: TypedRoll,
	luck = chance
): void {
	gmOnly(user);
	transaction(db, () => {
		const from = waiting(db, date);
		const who = from.people.find((p) => p.id === id);
		if (!who) throw new CharacterError(404, 'They are not in this roll.');
		const again = {
			...who,
			...told(() => rollVigor(who.die, who.wildCard, who.mods, luck, typed))
		};
		record(db, user, `${who.name} rolled again for ${dayText(date)}`, [
			{
				key: `roll:${date}`,
				from,
				to: { ...from, people: from.people.map((p) => (p.id === id ? again : p)) }
			}
		]);
	});
}
/** Each failure becomes a level of Fatigue. Someone Incapacitated by Fatigue already has no more. */
export function acceptDay(db: Db, user: SessionUser, date: string): void {
	gmOnly(user);
	transaction(db, () => {
		const from = waiting(db, date);
		const people = from.people.map((p): Roller => {
			if (!p.failed) return p;
			const { doc } = getCharacter(db, user, p.id);
			const state = stateOf(db, p.id, broughtBy(doc).profile);
			if (state.fatigue >= 3) return p;
			return {
				...p,
				gave: true,
				...(state.fatigue === 2 && !state.incapacitated ? { down: true as const } : {})
			};
		});
		record(db, user, `The day's Vigor roll accepted for ${dayText(date)}`, [
			{ key: `roll:${date}`, from, to: { ...from, accepted: true, people } }
		]);
	});
}
/** Drop a roll that waits, or delete one accepted and take back the Fatigue it gave. */
export function deleteDayRoll(db: Db, user: SessionUser, date: string): void {
	gmOnly(user);
	transaction(db, () => {
		const from = rollOn(db, day(date));
		if (!from) throw new CharacterError(404, 'There is no roll for that day.');
		record(db, user, `The day's Vigor roll deleted for ${dayText(date)}`, [
			restsOn(db, date),
			{ key: `roll:${date}`, from, to: null }
		]);
	});
}

export interface ShownRoll {
	accepted: boolean;
	terms: string;
	people: {
		id: string;
		name: string;
		mods: string;
		dice: string;
		total: number;
		failed: boolean;
		crit: boolean;
		gave: boolean;
		down: boolean;
		notes: string[];
	}[];
}
export function showRoll(db: Db, user: SessionUser, date: string): ShownRoll | undefined {
	gmOnly(user);
	const r = rollOn(db, date);
	if (!r) return undefined;
	const food = { full: 'full rations', short: 'short rations', none: 'no food' }[r.terms.rations];
	return {
		accepted: r.accepted,
		terms: [r.terms.wet, food, ...(r.terms.fought ? ['a fight'] : [])].join(', '),
		people: r.people.map((p) => ({
			id: p.id,
			name: p.name,
			mods: plusText(p.mods),
			dice: rollText(p.roll),
			total: p.total,
			failed: p.failed,
			crit: p.roll.crit,
			gave: Boolean(p.gave),
			down: Boolean(p.down),
			notes: p.notes
		}))
	};
}
