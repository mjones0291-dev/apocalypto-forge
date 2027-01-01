import {
	addMonths,
	isMonth,
	monthOf,
	monthText,
	phasesIn,
	seasonsIn,
	weeksOf
} from '@sw-char/engine';
import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import type { SessionUser } from '#lib/server/auth.ts';
import {
	getCalendar,
	moveClock,
	nowOf,
	openCalendar,
	saveCalendar,
	setClock,
	SUGGESTED
} from '#lib/server/calendar.ts';
import type { Db } from '#lib/server/db.ts';
import { listLog, seenLog } from '#lib/server/log.ts';
import { act } from '#lib/server/respond.ts';
import { ANY_PLAYER } from '#lib/server/world.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** `?month=2046-11`, or the month it is; `?as=player` shows the GM what players get. */
export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	const preview = user.role === 'gm' && url.searchParams.get('as') === 'player';
	const reader = preview ? ANY_PLAYER : user;
	const gm = reader.role === 'gm';
	const calendar = getCalendar(db, reader);
	if (!calendar) return { gm, preview, suggested: gm ? SUGGESTED : undefined };

	const asked = url.searchParams.get('month') ?? '';
	const month = isMonth(asked) ? asked : monthOf(calendar.date);
	const weeks = weeksOf(month);
	const [from, to] = [weeks[0]![0]!, weeks.at(-1)![6]!];
	const phases = new Map(phasesIn(calendar.station, from, to).map((p) => [p.date, p.what]));
	const seasons = new Map(seasonsIn(calendar.station, from, to).map((s) => [s.date, s.what]));
	const log = gm
		? listLog(db, user, { from, to }).map((e) => ({ ...e, hidden: !e.seen }))
		: seenLog(db, reader, { from, to }).map((e) => ({ ...e, hidden: false }));
	const near = (n: number) => {
		const m = addMonths(month, n);
		return isMonth(m) ? { month: m, name: monthText(m) } : undefined;
	};
	return {
		gm,
		preview,
		now: nowOf(calendar),
		month: { name: monthText(month), before: near(-1), after: near(1) },
		weeks: weeks.map((week) =>
			week.map((date) => ({
				date,
				inside: monthOf(date) === month,
				phase: phases.get(date),
				season: seasons.get(date),
				log: log
					.filter((e) => e.date === date)
					.map(({ id, title, hidden }) => ({ id, title, hidden }))
			}))
		),
		// The rest of the settings are the GM's.
		...(gm ? { calendar } : {})
	};
};

type Work = (db: Db, user: SessionUser, form: FormData) => void;
const action = (work: Work) => async (event: RequestEvent) => {
	const user = requireUser(event.locals.user, 'gm');
	const form = await event.request.formData();
	return act(() => {
		work(getDb(), user, form);
		return resolve('/calendar');
	});
};
const field = (form: FormData, name: string) => String(form.get(name) ?? '');
/** An empty field is a mistake, not a zero. */
const number = (text: string) => (text.trim() ? Number(text) : NaN);

export const actions: Actions = {
	settings: action((db, user, f) => {
		const was = getCalendar(db, user);
		saveCalendar(db, user, {
			// The clock is moved by its own form once it runs.
			date: was?.date ?? field(f, 'date'),
			time: was?.time ?? field(f, 'time'),
			shared: was?.shared ?? false,
			station: {
				name: field(f, 'name'),
				lat: number(field(f, 'lat')),
				lon: number(field(f, 'lon')),
				utc: number(field(f, 'utc')),
				daylight: f.get('daylight') === 'yes'
			}
		});
	}),
	clock: action((db, user, f) =>
		setClock(db, user, field(f, 'was'), { date: field(f, 'date'), time: field(f, 'time') })
	),
	move: action((db, user, f) => moveClock(db, user, field(f, 'was'), field(f, 'move'))),
	open: action((db, user, f) => openCalendar(db, user, field(f, 'on') === 'yes'))
};
