import { createHash, randomInt } from 'node:crypto';
import {
	addDays,
	bestOf,
	CommunityError,
	communityDues,
	dayText,
	daysBetween,
	DECK,
	evaluate,
	FightError,
	formatTrait,
	healOver,
	isDate,
	isTime,
	mendingOf,
	monthIn,
	plusText,
	rollText,
	runChain,
	timeText,
	typeHealing,
	winterDays,
	type Amendment,
	type Card,
	type Chain,
	type ChainItem,
	type ChainSaved,
	type CharacterDoc,
	type CommunityStep,
	type Healing,
	type Patient,
	type TraitRoll
} from '@sw-char/engine';
import { z } from 'zod';
import type { SessionUser } from './auth.ts';
import { read, type Calendar } from './calendar.ts';
import { CharacterError, gmOnly, listCharacters } from './characters.ts';
import { listSheets, sheetNow, type SheetNow } from './communities.ts';
import type { DayRoll } from './day-roll.ts';
import { transaction, type Db } from './db.ts';
import { getGroup } from './groups.ts';
import { allMarks, markOf, record, rollOn, weatherDays, type Change } from './history.ts';
import { insertLog, type Ref } from './log.ts';
import type { Body } from './outside.ts';
import { broughtBy, openFightOf, stateOf } from './play.ts';
import { rules } from './ruleset.ts';
import { drawFor } from './weather.ts';

/**
 * The passing of time. The GM says how far the clock goes, and everything that comes due until then
 * is gathered in one list: weather, rations and fodder, rest, healing, and the weeks and months of
 * each community. The list waits, its dice thrown and saved, while the GM changes or leaves out
 * what they like. Accepting it does all of it in one step of the calendar's history, so that one
 * undo takes back the whole of it. Only the GM has any part of this.
 *
 * Everything is counted from the day it was last counted to, so an hour here and a day there are
 * never lost: they come due with the next list. What is left out is not due again.
 */
export interface PassingLuck {
	die: (sides: number) => number;
	card: () => Card;
}
const chance: PassingLuck = {
	die: (sides) => randomInt(1, sides + 1),
	card: () => DECK[randomInt(DECK.length)]!
};
/** The most days that are counted at once. */
export const MOST_COUNTED = 100;
const WAITING = 'passage';

// ---- the party's stores -----------------------------------------------------------------

const amount = z
	.number('Give a number.')
	.min(0, 'Give 0 or more.')
	.max(100_000, 'That is too many.');
const Party = z.object({
	/** A group of the GM's; without one, every player character. */
	group: z.string().optional(),
	/** How many eat the rations, and how many the fodder. */
	people: amount.int('Give whole people.'),
	horses: amount.int('Give whole horses.'),
	/** In person-days and horse-days. */
	rations: amount,
	fodder: amount
});
export type Party = z.output<typeof Party>;

export const getParty = (db: Db): Party | undefined => markOf<Party>(db, 'party');
export function saveParty(db: Db, user: SessionUser, input: unknown): void {
	gmOnly(user);
	const parsed = Party.safeParse(input);
	if (!parsed.success) throw new CharacterError(400, parsed.error.issues[0]!.message);
	const party = parsed.data;
	if (!party.group) delete party.group;
	else getGroup(db, user, party.group);
	transaction(db, () => {
		if (!read(db)) throw new CharacterError(409, 'Set the date first.');
		record(db, user, 'The party’s stores changed', [
			{ key: 'party', from: getParty(db) ?? null, to: party }
		]);
	});
}
export function removeParty(db: Db, user: SessionUser): void {
	gmOnly(user);
	transaction(db, () =>
		record(db, user, 'The party’s stores taken away', [
			{ key: 'party', from: getParty(db) ?? null, to: null }
		])
	);
}

// ---- the list that waits ----------------------------------------------------------------

interface Rest {
	on?: boolean;
	levels?: number;
}
interface Heal {
	on?: boolean;
	from?: string;
	other?: number;
	thrown: TraitRoll[];
}
interface Waiting {
	to: { date: string; time: string };
	/** The clock, and what had been counted, as the list was made. */
	was: string;
	basis: string;
	/** The day it is counted from. */
	since: string;
	/** The GM said so, whatever had been counted before. */
	chosen?: true;
	weather: string[];
	rations: { on?: boolean; amount?: number };
	fodder: { on?: boolean; amount?: number };
	rest: Record<string, Rest>;
	heal: Record<string, Heal>;
	sheets: Record<string, { revision: number; off?: true; kept: Record<string, ChainSaved> }>;
	log: boolean;
}

const load = (db: Db): Waiting | undefined => {
	const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(WAITING) as
		{ value: string } | undefined;
	return row && (JSON.parse(row.value) as Waiting);
};
const keep = (db: Db, w: Waiting): void => {
	db.prepare(
		'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'
	).run(WAITING, JSON.stringify(w));
};
const forget = (db: Db) => db.prepare('DELETE FROM settings WHERE key = ?').run(WAITING);

const clockOf = (c: Calendar) => `${c.date} ${c.time}`;
const basisOf = (db: Db) => JSON.stringify(allMarks(db));
const settledOf = (db: Db, c: Calendar) => markOf(db, 'settled') ?? c.date;
const earlier = (a: string, b: string) => (a < b ? a : b);

/** Days gone by that nothing has been counted for, for the calendar to say so. */
export function uncounted(db: Db, user: SessionUser): { since: string; days: number } | undefined {
	gmOnly(user);
	const c = read(db);
	if (!c) return undefined;
	const since = settledOf(db, c);
	return { since, days: Math.max(0, daysBetween(since, c.date)) };
}
export const passageWaits = (db: Db): boolean => load(db) !== undefined;

function running(db: Db, user: SessionUser): Calendar {
	gmOnly(user);
	const c = read(db);
	if (!c) throw new CharacterError(409, 'Set the date first.');
	return c;
}
/** The rules code refuses in words for the GM. */
function told<T>(work: () => T): T {
	try {
		return work();
	} catch (err) {
		if (err instanceof FightError || err instanceof CommunityError)
			throw new CharacterError(400, err.message);
		throw err;
	}
}

// ---- working it out -----------------------------------------------------------------------

interface Person {
	id: string;
	name: string;
	busy: boolean;
	nights: number;
	levels: number;
	rests: boolean;
	heals: boolean;
	before: Body;
	after: Body;
	/** Days healing is counted from, as it was and as it will be. */
	mark: { from?: string; to?: string };
	die: string;
	maxWounds: number;
	notes: string[];
	every?: number;
	other?: number;
	healing?: Healing;
	patient?: Patient;
}
interface Place {
	id: string;
	sheet: SheetNow;
	off: boolean;
	mark: { from?: string; to: string };
	chain: Chain;
}
interface Worked {
	days: number;
	party?: Party;
	rations?: Store;
	fodder?: Store;
	people: Person[];
	places: Place[];
	/** Days without weather, for the GM to pick from. */
	open: string[];
}
interface Store {
	on: boolean;
	due: number;
	amount: number;
	taken: number;
	left: number;
	short: number;
}
const tenth = (n: number) => Math.round(n * 10) / 10;

function storeOf(have: number, due: number, ask: { on?: boolean; amount?: number }): Store {
	const on = ask.on ?? true;
	const amount = ask.amount ?? due;
	const taken = on ? Math.min(have, amount) : 0;
	return {
		on,
		due,
		amount,
		taken,
		left: tenth(have - taken),
		short: on ? tenth(amount - taken) : 0
	};
}

const idsOf = (doc: CharacterDoc): string[] => {
	const { edges, hindrances, augmentations, abilities } = evaluate(doc, rules).state;
	return [
		...edges.map((e) => e.id),
		...hindrances.map((h) => h.id),
		...augmentations.map((a) => a.id),
		...abilities.flatMap((a) => ('id' in a ? [a.id] : []))
	];
};

/** The days whose Vigor rolls gave someone the Fatigue they have, the last first. */
function wornOn(db: Db, id: string, levels: number): string[] {
	const rows = db
		.prepare(
			`SELECT DISTINCT date FROM calendar_fatigue
			 WHERE character_id = ? AND now > was ORDER BY date DESC`
		)
		.all(id) as unknown as { date: string }[];
	return rows
		.map((r) => r.date)
		.filter((date) => {
			const roll: DayRoll | undefined = rollOn(db, date);
			return roll?.accepted && roll.people.some((p) => p.id === id && p.gave);
		})
		.slice(0, levels);
}

function person(
	db: Db,
	w: Waiting,
	c: { id: string; doc: CharacterDoc },
	luck?: PassingLuck
): Person | undefined {
	const { profile, fighter } = broughtBy(c.doc);
	const state = stateOf(db, c.id, profile);
	if (state.dead || (!state.wounds && !state.fatigue)) return undefined;
	const saved = markOf(db, `heals:${c.id}`);
	const ask = w.heal[c.id];
	const counted = saved ?? w.since;
	const from = ask?.from ?? (w.chosen && counted < w.since ? w.since : counted);

	const rolled = wornOn(db, c.id, 1)[0];
	const start = rolled && rolled > w.since ? rolled : w.since;
	const nights = Math.max(0, daysBetween(start, w.to.date));
	const rest = w.rest[c.id];
	const busy = openFightOf(db, c.id) !== undefined;
	const rests = !busy && state.fatigue > 0 && nights > 0 && (rest?.on ?? true);
	const levels = rest?.levels ?? Math.min(state.fatigue, nights);
	const rested = rests ? Math.min(levels, state.fatigue) : 0;
	const fatigue = state.fatigue - rested;

	const mending = mendingOf(idsOf(c.doc));
	const patient: Patient = {
		state,
		profile,
		die: fighter.attributes.vigor,
		mending,
		from,
		to: w.to.date,
		...(ask?.other ? { other: { value: ask.other, reason: 'Support and the like' } } : {}),
		// A level comes back each night, as many as do.
		fatigueOn: (date) => state.fatigue - Math.min(rested, Math.max(0, daysBetween(start, date)))
	};
	const heals = !busy && state.wounds > 0 && !state.bleedingOut && (ask?.on ?? true);
	let healing: Healing | undefined;
	if (!busy && state.wounds > 0 && !state.bleedingOut) {
		const thrown = ask?.thrown ?? [];
		healing = healOver(patient, thrown, luck?.die);
		if (luck && (ask || thrown.length)) w.heal[c.id] = { ...ask, thrown };
	}
	const wounds = heals ? healing!.wounds : state.wounds;
	const dying = heals && healing!.dying;
	const healed = state.wounds - wounds;
	const up =
		fatigue < 3 && (healed > 0 || (state.fatigue === 3 && state.wounds < profile.maxWounds));
	// Left out, the days have gone by all the same.
	const { every } = mending;
	const passed = every
		? addDays(from, Math.max(0, Math.floor(daysBetween(from, w.to.date) / every)) * every)
		: from;
	const next = busy ? counted : heals ? healing!.next : passed;
	return {
		id: c.id,
		name: c.doc.name,
		busy,
		nights,
		levels,
		rests,
		heals,
		before: { wounds: state.wounds, fatigue: state.fatigue, out: state.incapacitated },
		after: { wounds, fatigue, out: dying || (state.incapacitated && !up) },
		mark: {
			...(saved ? { from: saved } : {}),
			...(wounds && next ? { to: next } : {})
		},
		die: formatTrait(fighter.attributes.vigor),
		maxWounds: profile.maxWounds,
		notes: [
			...mending.notes,
			...(state.bleedingOut ? ['Bleeding Out: that comes before any healing'] : [])
		],
		...(every ? { every } : {}),
		...(ask?.other ? { other: ask.other } : {}),
		...(healing ? { healing, patient } : {})
	};
}

/** Whether the last thing like an autumn restock came since the last month that was not autumn. */
function restocked(steps: CommunityStep[]): boolean {
	let done = false;
	for (const s of steps) {
		if (s.kind === 'month' && ![10, 11, 12].includes(monthIn(s.title) ?? 0)) done = false;
		if (s.kind === 'restock') done = true;
	}
	return done;
}

function place(
	db: Db,
	c: Calendar,
	w: Waiting,
	id: string,
	luck?: PassingLuck,
	amend?: { key: string; amendment: Amendment }
): Place | undefined {
	const sheet = sheetNow(db, id);
	if (!sheet) return undefined;
	const saved = markOf(db, `weeks:${id}`);
	const counted = saved ?? w.since;
	const from = w.chosen && counted < w.since ? w.since : counted;
	const { dues, weeksTo } = communityDues(c.station, w.since, w.to.date, from);
	const done = restocked(sheet.steps);
	const ask = w.sheets[id];
	const chain = runChain(
		sheet.state,
		dues.map((d) => (d.kind === 'restock' ? { ...d, done } : d)),
		ask?.kept ?? {},
		luck,
		amend
	);
	if (luck)
		w.sheets[id] = {
			revision: sheet.revision,
			...(ask?.off ? { off: true } : {}),
			kept: chain.saved
		};
	return {
		id,
		sheet,
		off: Boolean(ask?.off),
		mark: { ...(saved ? { from: saved } : {}), to: weeksTo },
		chain
	};
}

/**
 * All of it as it stands. With `luck`, dice still missing are thrown and put in `w`; without, it
 * refuses when there are some, which is when something has changed since.
 */
function work(
	db: Db,
	user: SessionUser,
	c: Calendar,
	w: Waiting,
	luck?: PassingLuck,
	amend?: { sheet: string; key: string; amendment: Amendment }
): Worked {
	const days = Math.max(0, daysBetween(w.since, w.to.date));
	const party = getParty(db);
	let members: Set<string> | undefined;
	if (party?.group)
		try {
			members = new Set(getGroup(db, user, party.group).members.map((m) => m.characterId));
		} catch (err) {
			// The group has been deleted since: then it is every player character.
			if (!(err instanceof CharacterError)) throw err;
		}
	const people = listCharacters(db, user)
		.filter((x) => (members ? members.has(x.id) : x.doc.kind === 'pc'))
		.flatMap((x) => person(db, w, x, luck) ?? []);
	const places = listSheets(db, user).flatMap(
		(s) => place(db, c, w, s.id, luck, amend?.sheet === s.id ? amend : undefined) ?? []
	);
	const had = weatherDays(db, w.since, w.to.date);
	const open: string[] = [];
	for (let d = addDays(w.since, 1); d <= w.to.date; d = addDays(d, 1))
		if (!had.has(d)) open.push(d);
	return {
		days,
		...(party
			? {
					party,
					...(party.people && days
						? { rations: storeOf(party.rations, party.people * days, w.rations) }
						: {}),
					...(party.horses && days
						? {
								fodder: storeOf(
									party.fodder,
									party.horses * winterDays(w.since, w.to.date),
									w.fodder
								)
							}
						: {})
				}
			: {}),
		people,
		places,
		open
	};
}

// ---- for the page --------------------------------------------------------------------------

export interface ShownItem {
	key: string;
	date: string;
	kind: ChainItem['kind'];
	title: string;
	on: boolean;
	draft?: {
		kind: Exclude<ChainItem['kind'], 'month'>;
		outcome: NonNullable<ChainItem['outcome']>;
		other?: { value: number; reason: string };
	};
}
export interface ShownPassage {
	from: string;
	to: { date: string; time: string };
	days: number;
	party?: Party;
	rations?: Store;
	fodder?: Store;
	weather: { date: string; on: boolean }[];
	people: {
		id: string;
		name: string;
		busy: boolean;
		nights: number;
		levels: number;
		rests: boolean;
		heals: boolean;
		before: Body;
		after: Body;
		die: string;
		notes: string[];
		/** Healing is counted from this day, so many days between rolls. */
		from?: string;
		every?: number;
		other?: number;
		dying: boolean;
		rolls: {
			date: string;
			dice: string;
			mods: string;
			total: number;
			crit: boolean;
			healed: number;
		}[];
	}[];
	places: {
		id: string;
		name: string;
		off: boolean;
		/** A roll waits on the sheet itself, which comes first. */
		waiting: boolean;
		revision: number;
		items: ShownItem[];
		food: { from: number; to: number };
	}[];
	log: boolean;
	/** What is still to be answered. */
	open: string[];
	/** Stands for all of this, so that only what was looked at is accepted. */
	seen: string;
}

function show(w: Waiting, x: Worked): ShownPassage {
	const out: Omit<ShownPassage, 'seen'> = {
		from: w.since,
		to: w.to,
		days: x.days,
		...(x.party ? { party: x.party } : {}),
		...(x.rations ? { rations: x.rations } : {}),
		...(x.fodder ? { fodder: x.fodder } : {}),
		weather: x.open.map((date) => ({ date, on: w.weather.includes(date) })),
		people: x.people
			// Someone with nothing due yet is counted on without a word.
			.filter(
				(p) =>
					p.busy || p.before.fatigue || p.healing?.rolls.length || p.notes.length || p.before.wounds
			)
			.map((p) => ({
				id: p.id,
				name: p.name,
				busy: p.busy,
				nights: p.nights,
				levels: p.levels,
				rests: p.rests,
				heals: p.heals,
				before: p.before,
				after: p.after,
				die: p.die,
				notes: p.notes,
				...(p.patient ? { from: p.patient.from } : {}),
				...(p.every ? { every: p.every } : {}),
				...(p.other ? { other: p.other } : {}),
				dying: Boolean(p.heals && p.healing?.dying),
				rolls: (p.healing?.rolls ?? []).map((r) => ({
					date: r.date,
					dice: rollText(r.roll),
					mods: plusText(r.mods),
					total: r.total,
					crit: r.crit,
					healed: r.healed
				}))
			})),
		places: x.places
			.filter((p) => p.chain.items.length)
			.map((p) => ({
				id: p.id,
				name: p.sheet.name,
				off: p.off,
				waiting: p.sheet.waiting,
				revision: p.sheet.revision,
				items: p.chain.items.map((i) => ({
					key: i.key,
					date: i.date,
					kind: i.kind,
					title: i.title,
					on: i.on,
					...(i.draft && i.outcome
						? {
								draft: {
									kind: i.draft.kind,
									outcome: i.outcome,
									...(i.draft.other ? { other: i.draft.other } : {})
								}
							}
						: {})
				})),
				food: { from: p.sheet.state.food, to: p.off ? p.sheet.state.food : p.chain.after.food }
			})),
		log: w.log,
		open: x.places.flatMap((p) => (p.off ? [] : p.chain.open.map((o) => `${p.sheet.name}, ${o}`)))
	};
	return {
		...out,
		seen: createHash('sha256').update(JSON.stringify(out)).digest('hex').slice(0, 16)
	};
}

/** The list that waits, or why it has to be brought up to date first. */
export function getPassage(
	db: Db,
	user: SessionUser
): { list: ShownPassage } | { stale: string; to: { date: string; time: string } } | undefined {
	gmOnly(user);
	const w = load(db);
	if (!w) return undefined;
	const why = changedSince(db, w);
	if (why) return { stale: why, to: w.to };
	try {
		const c = running(db, user);
		return { list: show(w, work(db, user, c, w)) };
	} catch (err) {
		if (err instanceof FightError || err instanceof CommunityError)
			return { stale: 'Someone’s Wounds or Fatigue have changed', to: w.to };
		throw err;
	}
}
function changedSince(db: Db, w: Waiting): string | undefined {
	const c = read(db);
	if (!c) return 'The calendar has been deleted';
	if (clockOf(c) !== w.was) return 'The clock has been moved';
	if (basisOf(db) !== w.basis) return 'What has been counted, or the party’s stores, have changed';
	for (const [id, s] of Object.entries(w.sheets)) {
		const now = sheetNow(db, id);
		if (now?.revision !== s.revision)
			return now ? `The community sheet of ${now.name} has changed` : 'A community sheet is gone';
	}
	return undefined;
}

// ---- what the GM does to it ----------------------------------------------------------------

/** Make the list, up to a day and time. `since` counts from another day than it was counted to. */
export function beginPassage(
	db: Db,
	user: SessionUser,
	was: string,
	ask: { date: string; time: string; since?: string },
	luck = chance
): void {
	transaction(db, () => {
		const c = running(db, user);
		if (load(db))
			throw new CharacterError(409, 'A list is waiting already. Accept it or drop it first.');
		if (clockOf(c) !== was)
			throw new CharacterError(409, 'The clock has been moved in another window. Look again.');
		if (!isDate(ask.date)) throw new CharacterError(400, 'Give a date from 1900 to 2199.');
		if (!isTime(ask.time)) throw new CharacterError(400, 'Give a time of day.');
		if (`${ask.date} ${ask.time}` < was)
			throw new CharacterError(400, 'Time only passes forward. Set the clock to go back.');
		const settled = settledOf(db, c);
		// The clock may have been set back to before what has been counted: then no day is new.
		const since = ask.since ?? earlier(settled, ask.date);
		if (!isDate(since) || since > ask.date)
			throw new CharacterError(400, 'Count from a day no later than the one the clock goes to.');
		if (daysBetween(since, ask.date) > MOST_COUNTED)
			throw new CharacterError(
				400,
				`That is ${daysBetween(since, ask.date)} days to count, and ${MOST_COUNTED} are the most at once. Go a shorter way first, or count from a later day.`
			);
		const w: Waiting = {
			to: { date: ask.date, time: ask.time },
			was,
			basis: basisOf(db),
			since,
			...(ask.since && ask.since !== settled ? { chosen: true } : {}),
			weather: [],
			rations: {},
			fodder: {},
			rest: {},
			heal: {},
			sheets: {},
			log: true
		};
		told(() => work(db, user, c, w, luck));
		keep(db, w);
	});
}

export interface PassageAsk {
	weather: string[];
	rations?: { on: boolean; amount?: number };
	fodder?: { on: boolean; amount?: number };
	rest: Record<string, { on: boolean; levels?: number }>;
	heal: Record<
		string,
		{
			on: boolean;
			from?: string;
			other?: number;
			/** By the roll's place: what the dice came to at the table. */
			typed?: Record<number, { die?: number; wild?: number }>;
		}
	>;
	log: boolean;
}

/** Change the list, throwing any dice it then needs besides. */
function amending(
	db: Db,
	user: SessionUser,
	change: (w: Waiting, c: Calendar) => { sheet: string; key: string; amendment: Amendment } | void,
	luck: PassingLuck
): void {
	transaction(db, () => {
		const c = running(db, user);
		const w = waitingNow(db);
		told(() => {
			const amend = change(w, c);
			work(db, user, c, w, luck, amend ?? undefined);
		});
		keep(db, w);
	});
}
function waitingNow(db: Db): Waiting {
	const w = load(db);
	if (!w) throw new CharacterError(409, 'There is no list waiting. Load the page again.');
	const why = changedSince(db, w);
	if (why) throw new CharacterError(409, `${why}. Bring the list up to date first.`);
	return w;
}
const count = (n: number | undefined, max: number, what: string) => {
	if (n !== undefined && !(Number.isFinite(n) && n >= 0 && n <= max))
		throw new CharacterError(400, `${what}: give a number from 0 to ${max}.`);
	return n;
};

/** Everything but the communities. */
export function amendPassage(db: Db, user: SessionUser, ask: PassageAsk, luck = chance): void {
	amending(
		db,
		user,
		(w, c) => {
			const now = work(db, user, c, w);
			w.weather = ask.weather.filter((d) => now.open.includes(d)).sort();
			w.log = ask.log;
			for (const [key, was] of [
				['rations', now.rations],
				['fodder', now.fodder]
			] as const) {
				const said = ask[key];
				if (!said || !was) continue;
				const n = count(said.amount, 100_000, key === 'rations' ? 'Rations' : 'Fodder');
				// As much as is due goes on being as much as is due.
				w[key] = { on: said.on, ...(n === undefined || n === was.due ? {} : { amount: n }) };
			}
			for (const p of now.people) {
				const rest = ask.rest[p.id];
				if (rest) {
					const levels = count(rest.levels, 3, `${p.name}, levels of Fatigue`);
					if (levels !== undefined && !Number.isInteger(levels))
						throw new CharacterError(400, 'Fatigue comes back in whole levels.');
					w.rest[p.id] = {
						on: rest.on,
						...(levels === undefined || levels === Math.min(p.before.fatigue, p.nights)
							? {}
							: { levels })
					};
				}
				const heal = ask.heal[p.id];
				if (!heal || !p.patient) continue;
				const had = w.heal[p.id] ?? { thrown: [] };
				const other = heal.other ?? 0;
				if (!Number.isInteger(other) || Math.abs(other) > 20)
					throw new CharacterError(400, 'Another modifier is a whole number from −20 to 20.');
				const { from } = heal;
				if (
					from !== undefined &&
					(!isDate(from) || from > w.to.date || daysBetween(from, w.to.date) > MOST_COUNTED)
				)
					throw new CharacterError(
						400,
						`${p.name}: count from a day within the ${MOST_COUNTED} before the clock stops.`
					);
				const thrown = [...had.thrown];
				for (const [i, t] of Object.entries(heal.typed ?? {})) {
					const old = thrown[Number(i)];
					if (!old || (t.die === undefined && t.wild === undefined)) continue;
					const sum = (f: number[]) => f.reduce((a, b) => a + b, 0);
					thrown[Number(i)] = typeHealing(p.patient, luck.die, {
						dice: [t.die ?? sum(old.dice[0]!)],
						wild: old.wild ? (t.wild ?? sum(old.wild)) : null
					});
				}
				w.heal[p.id] = {
					on: heal.on,
					// The day it is counted from anyway need not be said.
					...(from !== undefined && from !== (had.from ?? p.patient.from)
						? { from }
						: had.from
							? { from: had.from }
							: {}),
					...(other ? { other } : {}),
					thrown
				};
			}
		},
		luck
	);
}

/** One healing roll again, for a Benny. The better one stands, and a Critical Failure stays. */
export function rerollHealing(
	db: Db,
	user: SessionUser,
	id: string,
	at: number,
	luck = chance
): void {
	amending(
		db,
		user,
		(w, c) => {
			const p = work(db, user, c, w).people.find((x) => x.id === id);
			const old = p?.patient && p.healing?.rolls[at]?.roll;
			if (!old) throw new CharacterError(404, 'There is no such roll in the list.');
			if (old.crit)
				throw new CharacterError(400, 'A Critical Failure cannot be rolled again with a Benny.');
			const again = typeHealing(p.patient!, luck.die, {});
			// A new Critical Failure is one: it has to be taken.
			if (again.crit || bestOf(again) > bestOf(old)) w.heal[id]!.thrown[at] = again;
		},
		luck
	);
}

/** Answer, type over or roll again one of a community's rolls. */
export function amendDue(
	db: Db,
	user: SessionUser,
	sheet: string,
	key: string,
	read: (outcome: NonNullable<ChainItem['outcome']>) => Amendment,
	luck = chance
): void {
	amending(
		db,
		user,
		(w, c) => {
			const item = work(db, user, c, w)
				.places.find((p) => p.id === sheet)
				?.chain.items.find((i) => i.key === key);
			if (!item?.outcome) throw new CharacterError(404, 'There is no such roll in the list.');
			return { sheet, key, amendment: read(item.outcome) };
		},
		luck
	);
}
/** Take one thing of a community's, or leave it out; without a key, the whole sheet. */
export function pickDue(
	db: Db,
	user: SessionUser,
	sheet: string,
	key: string | undefined,
	on: boolean,
	luck = chance
): void {
	amending(
		db,
		user,
		(w) => {
			const s = w.sheets[sheet];
			if (!s) throw new CharacterError(404, 'That community is not in the list.');
			if (key) s.kept = { ...s.kept, [key]: { ...s.kept[key], on } };
			else if (on) delete s.off;
			else s.off = true;
		},
		luck
	);
}

/** Work the list out again on things as they are now. Dice already thrown are kept. */
export function refreshPassage(db: Db, user: SessionUser, luck = chance): void {
	transaction(db, () => {
		const c = running(db, user);
		const w = load(db);
		if (!w) throw new CharacterError(409, 'There is no list waiting. Load the page again.');
		w.was = clockOf(c);
		if (`${w.to.date} ${w.to.time}` < w.was) w.to = { date: c.date, time: c.time };
		w.basis = basisOf(db);
		if (!w.chosen) w.since = earlier(settledOf(db, c), w.to.date);
		if (w.since > w.to.date || daysBetween(w.since, w.to.date) > MOST_COUNTED)
			throw new CharacterError(409, 'The list no longer fits the clock. Drop it and make another.');
		for (const id of Object.keys(w.sheets)) if (!sheetNow(db, id)) delete w.sheets[id];
		told(() => work(db, user, c, w, luck));
		keep(db, w);
	});
}
export function dropPassage(db: Db, user: SessionUser): void {
	gmOnly(user);
	forget(db);
}

const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** Do all of it, as it was looked at. */
export function acceptPassage(db: Db, user: SessionUser, seen: string, luck = chance): void {
	transaction(db, () => {
		const c = running(db, user);
		const w = waitingNow(db);
		const x = told(() => work(db, user, c, w));
		const shown = show(w, x);
		if (shown.seen !== seen)
			throw new CharacterError(
				409,
				'Something in the list has changed since you looked. Look it over, then accept it.'
			);
		if (shown.open.length)
			throw new CharacterError(400, `Still to answer: ${shown.open.join('; ')}.`);
		const taking = x.places.filter((p) => !p.off && p.chain.steps.length);
		const blocked = taking.find((p) => p.sheet.waiting);
		if (blocked)
			throw new CharacterError(
				409,
				`${blocked.sheet.name}: a roll is waiting on the community sheet. Accept it or drop it there first.`
			);

		const lines: string[] = [];
		const links: Ref[] = [];
		const changes: Change[] = [
			{ key: 'clock', from: { date: c.date, time: c.time }, to: w.to },
			{
				key: 'settled',
				from: markOf(db, 'settled') ?? null,
				to: w.chosen || w.to.date > settledOf(db, c) ? w.to.date : settledOf(db, c)
			}
		];

		if (w.weather.length) {
			const drawn = drawFor(db, w.weather, luck);
			changes.push(...drawn.changes);
			lines.push(...drawn.lines.map(sentence));
		}
		if (x.party) {
			const { rations, fodder } = x;
			const to = {
				...x.party,
				...(rations ? { rations: rations.left } : {}),
				...(fodder ? { fodder: fodder.left } : {})
			};
			changes.push({ key: 'party', from: x.party, to });
			const tell = (s: Store | undefined, what: string, unit: string) => {
				if (s && (s.taken || s.short))
					lines.push(
						`${what}: ${some(s.taken, unit)} eaten, ${s.left} left.` +
							(s.short ? ` Short by ${some(s.short, unit)}.` : '')
					);
			};
			tell(rations, 'Rations', 'person-day');
			tell(fodder, 'Fodder', 'horse-day');
		}

		const rolls = new Set<string>();
		for (const p of x.people) {
			changes.push({ key: `heals:${p.id}`, from: p.mark.from ?? null, to: p.mark.to ?? null });
			if (
				JSON.stringify(p.before) === JSON.stringify(p.after) &&
				!(p.heals && p.healing!.rolls.length)
			)
				continue;
			changes.push({ key: `body:${p.id}`, from: p.before, to: p.after });
			links.push({ kind: 'character', id: p.id });
			const rested = p.before.fatigue - p.after.fatigue;
			// The Fatigue came of these rolls, so they have to stand for it to be given back.
			if (rested) for (const date of wornOn(db, p.id, rested)) rolls.add(date);
			if (rested) lines.push(`${p.name}: ${some(rested, 'level')} of Fatigue recovered.`);
			if (p.heals)
				for (const r of p.healing!.rolls)
					lines.push(
						`${p.name}, healing, ${dayText(r.date)}: ${r.total}, ` +
							(r.healed > 0
								? `${some(r.healed, 'Wound')} healed.`
								: r.healed < 0
									? 'a Critical Failure, and one Wound more.'
									: 'no change.')
					);
			if (p.heals && p.healing!.dying)
				lines.push(`${p.name} is Incapacitated: a Vigor roll every 12 hours (SWADE p. 96).`);
			else if (p.before.out && !p.after.out) lines.push(`${p.name} is up again.`);
		}
		for (const date of rolls) {
			const roll = rollOn(db, date)!;
			changes.push({ key: `roll:${date}`, from: roll, to: roll, needs: true });
		}
		// Whoever was healed in some other way is no longer counted.
		const listed = new Set(x.people.map((p) => p.id));
		for (const c of listCharacters(db, user)) {
			const mark = markOf(db, `heals:${c.id}`);
			if (mark && !listed.has(c.id) && !stateOf(db, c.id, broughtBy(c.doc).profile).wounds)
				changes.push({ key: `heals:${c.id}`, from: mark, to: null });
		}

		for (const p of x.places) {
			changes.push({ key: `weeks:${p.id}`, from: p.mark.from ?? null, to: p.mark.to });
			if (!taking.includes(p)) continue;
			changes.push({
				key: `sheet:${p.id}`,
				from: { last: p.sheet.last },
				to: { steps: p.chain.steps.map((step, i) => ({ seq: p.sheet.next + i, step })) }
			});
			links.push({ kind: 'entry', id: p.id });
			for (const s of p.chain.steps)
				lines.push(`${p.sheet.name}: ${[s.title, ...s.lines].map(sentence).join(' ')}`);
		}

		const title = x.days
			? `${some(x.days, 'day')} ${x.days === 1 ? 'goes' : 'go'} by`
			: 'Time goes by';
		if (w.log && lines.length) {
			const id = insertLog(db, user, {
				date: w.to.date,
				title,
				gmNotes: [
					`From ${dayText(w.since)} to ${dayText(w.to.date)}, ${timeText(w.to.time)}.`,
					...lines
				].join('\n'),
				links
			});
			changes.push({ key: `log:${id}`, from: null, to: true });
		}
		record(db, user, `${title}, to ${dayText(w.to.date)}, ${timeText(w.to.time)}`, changes);
		forget(db);
	});
}
