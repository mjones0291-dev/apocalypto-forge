import {
	addDays,
	astronomicalDay,
	clockAt,
	dayText,
	isDate,
	isTime,
	lightAt,
	momentOf,
	newMoons,
	timeText,
	type AstronomicalDay,
	type Station
} from '@sw-char/engine';
import { z } from 'zod';
import type { SessionUser } from './auth.ts';
import { CharacterError, gmOnly, isGm } from './characters.ts';
import { transaction, type Db } from './db.ts';
import { clearDays, markOf, record, type Change } from './history.ts';

/**
 * The campaign's calendar: the date and time it is in the game, and the place whose sun and moon
 * are worked out. There is none until the GM sets the date. Players get nothing of it until the
 * GM opens it to them.
 */
export const KEY = 'calendar';

const Calendar = z.object({
	date: z.string().refine(isDate, 'Give a date from 1900 to 2199.'),
	time: z.string().refine(isTime, 'Give a time of day.'),
	/** Open to players. */
	shared: z.boolean(),
	station: z.object({
		name: z.string().trim().min(1, 'Name the place.').max(120),
		lat: z
			.number('Give the latitude in degrees.')
			.min(-90, 'A latitude lies between -90 and 90.')
			.max(90, 'A latitude lies between -90 and 90.'),
		lon: z
			.number('Give the longitude in degrees.')
			.min(-180, 'A longitude lies between -180 and 180.')
			.max(180, 'A longitude lies between -180 and 180.'),
		utc: z
			.number('Give the hours from UTC.')
			.min(-12, 'The hours from UTC lie between -12 and 14.')
			.max(14, 'The hours from UTC lie between -12 and 14.')
			.multipleOf(0.25, 'Give the hours from UTC to a quarter of an hour.'),
		daylight: z.boolean()
	})
});
export type Calendar = z.output<typeof Calendar>;

/** Offered to a GM who has set nothing yet. */
export const SUGGESTED: Calendar = {
	date: '2046-10-29',
	time: '08:00',
	shared: false,
	station: { name: 'Radio Hill', lat: 37.7, lon: -91.5, utc: -6, daylight: false }
};

export function read(db: Db): Calendar | undefined {
	const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as
		{ value: string } | undefined;
	return row && Calendar.parse(JSON.parse(row.value));
}
/** The calendar in the parts that are undone one apart from another. */
const parts = (from: Calendar | undefined, to: Calendar | undefined): Change[] => {
	const clock = (c: Calendar | undefined) => (c ? { date: c.date, time: c.time } : null);
	return [
		{ key: 'clock', from: clock(from), to: clock(to) },
		{ key: 'open', from: from?.shared ?? null, to: to?.shared ?? null },
		{ key: 'place', from: from?.station ?? null, to: to?.station ?? null }
	];
};
const atText = (c: { date: string; time: string }) => `${dayText(c.date)}, ${timeText(c.time)}`;

/** Undefined when none has been set, and to a player while it is not open to them. */
export function getCalendar(db: Db, user: SessionUser): Calendar | undefined {
	const calendar = read(db);
	return calendar && (isGm(user) || calendar.shared) ? calendar : undefined;
}

function check(input: unknown): Calendar {
	const parsed = Calendar.safeParse(input);
	if (!parsed.success) throw new CharacterError(400, parsed.error.issues[0]!.message);
	return parsed.data;
}
/** The GM's settings for it, all at once. */
export function saveCalendar(db: Db, user: SessionUser, input: unknown): void {
	gmOnly(user);
	const next = check(input);
	transaction(db, () => {
		const was = read(db);
		const what = was ? 'The settings changed' : `The calendar started at ${atText(next)}`;
		record(db, user, what, [
			...parts(was, next),
			// The passing of time is counted from the day the calendar starts.
			...(was
				? []
				: [{ key: 'settled', from: markOf(db, 'settled') ?? null, to: next.date } as const])
		]);
	});
}
/**
 * All of it but the log: the clock, the weather, the days' rolls, the party's stores and how far
 * time has been counted. It can be undone.
 */
export function removeCalendar(db: Db, user: SessionUser): void {
	gmOnly(user);
	transaction(db, () => {
		const was = read(db);
		if (!was) throw new CharacterError(409, 'There is no calendar.');
		record(db, user, 'The calendar deleted', [...parts(was, undefined), ...clearDays(db)]);
	});
}

/** Change it as the GM saw it: another window may have moved the clock since. */
function change(
	db: Db,
	user: SessionUser,
	was: string,
	work: (c: Calendar) => { date: string; time: string }
): void {
	gmOnly(user);
	transaction(db, () => {
		const c = read(db);
		if (!c) throw new CharacterError(409, 'Set the date first.');
		if (`${c.date} ${c.time}` !== was)
			throw new CharacterError(409, 'The clock has been moved in another window. Look again.');
		const next = check({ ...c, ...work(c) });
		record(db, user, `The clock moved to ${atText(next)}`, parts(c, next));
	});
}
export const setClock = (
	db: Db,
	user: SessionUser,
	was: string,
	now: { date: string; time: string }
): void => change(db, user, was, () => now);

export const MOVES = ['hour', 'sunrise', 'sunset', 'day'] as const;
export type Move = (typeof MOVES)[number];
/** An hour or a day on, or to the next sunrise or sunset. */
export function moveClock(db: Db, user: SessionUser, was: string, move: string): void {
	change(db, user, was, ({ date, time, station }) => {
		if (move === 'day') return { date: addDays(date, 1), time };
		if (move === 'hour') return clockAt(station, momentOf(station, date, time) + 3_600_000);
		if (move !== 'sunrise' && move !== 'sunset')
			throw new CharacterError(400, 'Choose how far the clock goes.');
		const end = move === 'sunrise' ? 'from' : 'to';
		// Near the poles it may be months away.
		for (let day = date, n = 0; n < 200; day = addDays(day, 1), n++) {
			const at = astronomicalDay(station, day).sun[end];
			if (at && (day > date || at > time)) return { date: day, time: at };
		}
		throw new CharacterError(400, `There is no ${move} there in the next 200 days.`);
	});
}
export function openCalendar(db: Db, user: SessionUser, on: boolean): void {
	gmOnly(user);
	transaction(db, () => {
		const c = read(db);
		if (!c) throw new CharacterError(409, 'Set the date first.');
		const what = on ? 'The calendar opened to players' : 'The calendar closed to players';
		record(db, user, what, parts(c, { ...c, shared: on }));
	});
}

// ---- what a page shows -----------------------------------------------------------------

export interface Now {
	date: string;
	time: string;
	place: string;
	light: ReturnType<typeof lightAt>;
	today: AstronomicalDay;
}
/** How things stand by the clock. Nothing here is the GM's alone. */
export const nowOf = ({ date, time, station }: Calendar): Now => ({
	date,
	time,
	place: station.name,
	light: lightAt(station, date, time),
	today: astronomicalDay(station, date)
});

/** The new moon that a community's month began with, and the next. */
export function monthTurns(db: Db, user: SessionUser) {
	gmOnly(user);
	const c = read(db);
	if (!c) return undefined;
	const { last, next } = newMoons(c.station, c.date);
	return { today: c.date, last: last.date, next: next.date };
}

export type { Station };
