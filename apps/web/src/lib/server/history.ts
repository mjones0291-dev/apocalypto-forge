import type { Weather } from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { CharacterError, gmOnly } from './characters.ts';
import { transaction, type Db } from './db.ts';
import type { DayRoll } from './day-roll.ts';
import { Tiring } from './fatigue.ts';
import { Outside, outsideOf, type OutsideKey } from './outside.ts';

/**
 * What has been done to the calendar, step by step: the clock, the weather, the days' rolls. Every
 * change goes through `record`, which keeps what was there before, so that any step can be undone
 * and done again. A step can be undone while nothing later has changed the same thing.
 *
 * The Fatigue from a day's roll is given when the roll is accepted and taken back when it goes,
 * whichever way that happens: see `fatigue.ts`. What the passing of time does to characters,
 * community sheets and the log is in `outside.ts`.
 */
export type Key =
	'clock' | 'open' | 'place' | `weather:${string}` | `roll:${string}` | MarkKey | OutsideKey;
/**
 * `settled` is the day that everything has been counted to; `heals:` and `weeks:` are the days that
 * a character's healing and a community's weeks are counted from. `party` is the party's stores.
 */
export type MarkKey = 'settled' | 'party' | `heals:${string}` | `weeks:${string}`;
export interface Change {
	key: Key;
	from: unknown;
	to: unknown;
	/** Nothing changes here, but the step rests on it as it was. */
	needs?: true;
}
interface Step {
	id: number;
	turn: number;
	at: number;
	what: string;
	changes: Change[];
	note: string | null;
	undone: boolean;
}

const SETTING = 'calendar';
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const dayOf = (key: Key) => {
	const [column, date] = key.split(':') as [string, string | undefined];
	return date && (column === 'weather' || column === 'roll') ? { column, date } : undefined;
};
const isMark = (key: Key): key is MarkKey => /^(settled$|party$|heals:|weeks:)/.test(key);

// ---- reading and writing what the steps change --------------------------------------------

interface Saved {
	date: string;
	time: string;
	shared: boolean;
	station: unknown;
}
function settings(db: Db): Partial<Record<Key, unknown>> {
	const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(SETTING) as
		{ value: string } | undefined;
	if (!row) return {};
	const c = JSON.parse(row.value) as Saved;
	return { clock: { date: c.date, time: c.time }, open: c.shared, place: c.station };
}
export function markOf<T = string>(db: Db, key: MarkKey): T | undefined {
	const row = db.prepare('SELECT value FROM calendar_marks WHERE key = ?').get(key) as
		{ value: string } | undefined;
	return row && (JSON.parse(row.value) as T);
}
export const allMarks = (db: Db): { key: MarkKey; value: unknown }[] =>
	(
		db.prepare('SELECT key, value FROM calendar_marks ORDER BY key').all() as unknown as {
			key: MarkKey;
			value: string;
		}[]
	).map((r) => ({ key: r.key, value: JSON.parse(r.value) as unknown }));

function valueOf(db: Db, key: Key): unknown {
	if (isMark(key)) return markOf<unknown>(db, key) ?? null;
	const day = dayOf(key);
	if (!day) return settings(db)[key] ?? null;
	const row = db
		.prepare(`SELECT ${day.column} AS value FROM calendar_days WHERE date = ?`)
		.get(day.date) as { value: string | null } | undefined;
	return row?.value ? JSON.parse(row.value) : null;
}

export function weatherDays(db: Db, from: string, to: string): Map<string, Weather> {
	const rows = db
		.prepare(
			`SELECT date, weather FROM calendar_days
			 WHERE weather IS NOT NULL AND date BETWEEN ? AND ? ORDER BY date`
		)
		.all(from, to) as unknown as { date: string; weather: string }[];
	return new Map(rows.map((r) => [r.date, JSON.parse(r.weather) as Weather]));
}
export const weatherOn = (db: Db, date: string): Weather | undefined =>
	(valueOf(db, `weather:${date}`) as Weather | null) ?? undefined;
export const rollOn = (db: Db, date: string): DayRoll | undefined =>
	(valueOf(db, `roll:${date}`) as DayRoll | null) ?? undefined;

/** What it takes to empty every day, and to forget what has been counted. */
export function clearDays(db: Db): Change[] {
	const marks = allMarks(db).map((m): Change => ({ key: m.key, from: m.value, to: null }));
	const rows = db
		.prepare('SELECT date, weather, roll FROM calendar_days ORDER BY date')
		.all() as unknown as { date: string; weather: string | null; roll: string | null }[];
	const days = rows.flatMap((r): Change[] => [
		...(r.weather
			? [{ key: `weather:${r.date}` as const, from: JSON.parse(r.weather) as unknown, to: null }]
			: []),
		...(r.roll
			? [{ key: `roll:${r.date}` as const, from: JSON.parse(r.roll) as unknown, to: null }]
			: [])
	]);
	return [...days, ...marks];
}

function apply(db: Db, changes: Change[], outside: Outside): void {
	const set = settings(db);
	let touched = false;
	for (const { key, from, to, needs } of changes) {
		if (needs) continue;
		if (outsideOf(key)) {
			outside.change(key as OutsideKey, from, to);
			continue;
		}
		if (isMark(key)) {
			if (to === null) db.prepare('DELETE FROM calendar_marks WHERE key = ?').run(key);
			else
				db.prepare(
					`INSERT INTO calendar_marks (key, value) VALUES (?, ?)
					 ON CONFLICT (key) DO UPDATE SET value = excluded.value`
				).run(key, JSON.stringify(to));
			continue;
		}
		const day = dayOf(key);
		if (!day) {
			set[key] = to;
			touched = true;
			continue;
		}

		db.prepare(
			`INSERT INTO calendar_days (date, ${day.column}) VALUES (?, ?)
			 ON CONFLICT (date) DO UPDATE SET ${day.column} = excluded.${day.column}`
		).run(day.date, to === null ? null : JSON.stringify(to));
	}
	db.prepare('DELETE FROM calendar_days WHERE weather IS NULL AND roll IS NULL').run();
	if (!touched) return;
	const clock = set.clock as { date: string; time: string } | null;
	if (!clock) db.prepare('DELETE FROM settings WHERE key = ?').run(SETTING);
	else
		db.prepare(
			'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'
		).run(SETTING, JSON.stringify({ ...clock, shared: set.open, station: set.place }));
}

// ---- steps ------------------------------------------------------------------------------------

function steps(db: Db): Step[] {
	const rows = db
		.prepare(
			'SELECT id, turn, at, what, changes, note, undone_at FROM calendar_steps ORDER BY turn DESC'
		)
		.all() as unknown as {
		id: number;
		turn: number;
		at: number;
		what: string;
		changes: string;
		note: string | null;
		undone_at: number | null;
	}[];
	return rows.map(({ undone_at, changes, ...r }) => ({
		...r,
		changes: JSON.parse(changes) as Change[],
		undone: undone_at !== null
	}));
}
const nextTurn = (db: Db) =>
	(db.prepare('SELECT COALESCE(MAX(turn), 0) + 1 AS n FROM calendar_steps').get() as { n: number })
		.n;

const noted = (db: Db, id: number, tiring: Tiring, outside: Outside) =>
	db
		.prepare('UPDATE calendar_steps SET note = ? WHERE id = ?')
		.run([tiring.done(), outside.done()].filter(Boolean).join('. ') || null, id);

function tire(tiring: Tiring, changes: Change[]): void {
	for (const c of changes) {
		const day = dayOf(c.key);
		if (day?.column === 'roll')
			tiring.change(day.date, c.from as DayRoll | null, c.to as DayRoll | null);
	}
}

/** Make these changes and remember them. Call it in a transaction. Changing nothing leaves no step. */
export function record(db: Db, user: SessionUser, what: string, changes: Change[]): void {
	gmOnly(user);
	const real = changes.filter((c) => c.needs || !same(c.from, c.to));
	if (!real.some((c) => !c.needs)) return;
	const { lastInsertRowid } = db
		.prepare('INSERT INTO calendar_steps (turn, at, by, what, changes) VALUES (?, ?, ?, ?, ?)')
		.run(nextTurn(db), Date.now(), user.id, what, JSON.stringify(real));
	const id = Number(lastInsertRowid);
	const outside = new Outside(db, user);
	apply(db, real, outside);
	const tiring = new Tiring(db, user, id);
	tire(tiring, real);
	noted(db, id, tiring, outside);
}

/** The step, done after this one, that has to be undone before it. */
const blocker = (all: Step[], s: Step): Step | undefined =>
	all.find(
		(x) =>
			!x.undone &&
			x.turn > s.turn &&
			x.changes.some((c) => s.changes.some((mine) => mine.key === c.key))
	);
/**
 * A day whose Vigor roll was made on other weather than it would now have. The roll stands on the
 * weather, so the weather keeps still under it; whether players have it is another matter.
 */
export function heldByRoll(db: Db, changes: Change[]): string | undefined {
	const kind = (w: unknown) => w && [(w as Weather).band, (w as Weather).condition];
	for (const { key, from, to } of changes) {
		const day = dayOf(key);
		if (day?.column !== 'weather' || same(kind(from), kind(to)) || !rollOn(db, day.date)) continue;
		if (!changes.some((c) => c.key === `roll:${day.date}`)) return day.date;
	}
	return undefined;
}
/** Why the step cannot be turned round as things are; `side` is how they should stand now. */
function hindrance(db: Db, s: Step, side: 'from' | 'to'): string | undefined {
	for (const c of s.changes) {
		if (!outsideOf(c.key)) continue;
		const why = new Outside(db).hindrance(c.key as OutsideKey, c.from, c.to, side);
		if (why) return why;
	}
	return heldByRoll(db, s.changes) ||
		s.changes.some((c) => !outsideOf(c.key) && !same(valueOf(db, c.key), c[side]))
		? 'Something has changed since'
		: undefined;
}

export interface Done {
	id: number;
	at: number;
	what: string;
	undone: boolean;
	/** It can be undone, or done again, as things are now. */
	can: boolean;
	/** What has to be undone first. */
	after?: string;
	/** What else is in the way. */
	why?: string;
	/** Whom it did not touch, and why. */
	note?: string;
}
function shown(db: Db, all: Step[], s: Step): Done {
	const block = s.undone ? undefined : blocker(all, s);
	const why = block ? undefined : hindrance(db, s, s.undone ? 'from' : 'to');
	return {
		id: s.id,
		at: s.at,
		what: s.what,
		undone: s.undone,
		can: !block && !why,
		...(block ? { after: block.what } : {}),
		...(why ? { why } : {}),
		...(s.note ? { note: s.note } : {})
	};
}
/** The newest first. */
export function history(db: Db, user: SessionUser): Done[] {
	gmOnly(user);
	const all = steps(db);
	return all.map((s) => shown(db, all, s));
}
/**
 * What the two buttons do: undo the last thing done, and do again the last thing undone. `stuck` is
 * the last thing done when something outside the calendar keeps it from being undone.
 */
export function atHand(db: Db, user: SessionUser): { undo?: Done; redo?: Done; stuck?: Done } {
	gmOnly(user);
	const all = steps(db);
	const show = (s: Step | undefined) => s && shown(db, all, s);
	const undo = show(all.find((s) => !s.undone));
	const last = db
		.prepare(
			'SELECT id FROM calendar_steps WHERE undone_at IS NOT NULL ORDER BY undone_at DESC, turn LIMIT 1'
		)
		.get() as { id: number } | undefined;
	const redo = show(all.find((s) => s.id === last?.id));
	return {
		...(undo?.can ? { undo } : {}),
		...(undo?.why ? { stuck: undo } : {}),
		...(redo?.can ? { redo } : {})
	};
}

function find(db: Db, user: SessionUser, id: number) {
	gmOnly(user);
	const all = steps(db);
	const step = all.find((s) => s.id === id);
	if (!step) throw new CharacterError(404, 'That is no longer in the history.');
	return { all, step };
}
function turnRound(db: Db, user: SessionUser, id: number, changes: Change[], undo: boolean): void {
	const outside = new Outside(db, user);
	apply(db, changes, outside);
	const tiring = new Tiring(db, user, id);
	tiring.back(undo);
	if (!undo) tire(tiring, changes);
	noted(db, id, tiring, outside);
}

export function undoStep(db: Db, user: SessionUser, id: number): void {
	transaction(db, () => {
		const { all, step } = find(db, user, id);
		if (step.undone) throw new CharacterError(409, 'That is undone already.');
		const block = blocker(all, step);
		if (block) throw new CharacterError(409, `First undo: ${block.what}.`);
		const why = hindrance(db, step, 'to');
		if (why) throw new CharacterError(409, `${why}.`);
		turnRound(
			db,
			user,
			id,
			step.changes.map((c) => ({ ...c, from: c.to, to: c.from })),
			true
		);
		// Two undone within the same moment still go back in the right order.
		db.prepare(
			`UPDATE calendar_steps SET undone_at =
			 MAX(?, (SELECT COALESCE(MAX(undone_at), 0) + 1 FROM calendar_steps)) WHERE id = ?`
		).run(Date.now(), id);
	});
}
export function redoStep(db: Db, user: SessionUser, id: number): void {
	transaction(db, () => {
		const { step } = find(db, user, id);
		if (!step.undone) throw new CharacterError(409, 'That is done already.');
		const why = hindrance(db, step, 'from');
		if (why) throw new CharacterError(409, `${why}.`);
		turnRound(db, user, id, step.changes, false);
		db.prepare('UPDATE calendar_steps SET undone_at = NULL, turn = ? WHERE id = ?').run(
			nextTurn(db),
			id
		);
	});
}
/** Forget the steps. What they made of the calendar stays, and can no longer be undone. */
export function clearHistory(db: Db, user: SessionUser): void {
	gmOnly(user);
	db.prepare('DELETE FROM calendar_steps').run();
}
