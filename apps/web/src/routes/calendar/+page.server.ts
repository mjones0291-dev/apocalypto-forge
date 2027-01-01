import {
	addDays,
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
	removeCalendar,
	saveCalendar,
	setClock,
	SUGGESTED
} from '#lib/server/calendar.ts';
import type { Db } from '#lib/server/db.ts';
import { atHand } from '#lib/server/history.ts';
import { historyActions } from '#lib/server/history-form.ts';
import { listCharacters } from '#lib/server/characters.ts';
import { listGroups } from '#lib/server/groups.ts';
import { listLog, seenLog } from '#lib/server/log.ts';
import {
	beginPassage,
	getParty,
	passageWaits,
	removeParty,
	saveParty,
	uncounted
} from '#lib/server/passage.ts';
import { act } from '#lib/server/respond.ts';
import { listWeather, MOST_DAYS, seenWeather, type SeenWeather } from '#lib/server/weather.ts';
import { weatherActions } from '#lib/server/weather-form.ts';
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
	const hand = gm ? atHand(db, user) : undefined;
	if (!calendar) return { gm, preview, hand, suggested: gm ? SUGGESTED : undefined };

	const asked = url.searchParams.get('month') ?? '';
	const month = isMonth(asked) ? asked : monthOf(calendar.date);
	const weeks = weeksOf(month);
	const [from, to] = [weeks[0]![0]!, weeks.at(-1)![6]!];
	const phases = new Map(phasesIn(calendar.station, from, to).map((p) => [p.date, p.what]));
	const seasons = new Map(seasonsIn(calendar.station, from, to).map((s) => [s.date, s.what]));
	const log = gm
		? listLog(db, user, { from, to }).map((e) => ({ ...e, hidden: !e.seen }))
		: seenLog(db, reader, { from, to }).map((e) => ({ ...e, hidden: false }));
	const weather = (gm ? listWeather : seenWeather)(db, reader, from, to);
	const { date } = calendar;
	const near = (n: number) => {
		const m = addMonths(month, n);
		return isMonth(m) ? { month: m, name: monthText(m) } : undefined;
	};
	return {
		gm,
		preview,
		hand,
		now: nowOf(calendar),
		weather: (gm ? listWeather : seenWeather)(db, reader, date, date).get(date),
		month: { id: month, name: monthText(month), before: near(-1), after: near(1) },
		weeks: weeks.map((week) =>
			week.map((date) => ({
				date,
				inside: monthOf(date) === month,
				phase: phases.get(date),
				season: seasons.get(date),
				weather: cell(weather.get(date)),
				log: log
					.filter((e) => e.date === date)
					.map(({ id, title, hidden }) => ({ id, title, hidden }))
			}))
		),
		// The rest of the settings are the GM's.
		...(gm
			? {
					calendar,
					through: addDays(date, 6),
					most: MOST_DAYS,
					passing: {
						waits: passageWaits(db),
						counted: uncounted(db, user),
						tomorrow: addDays(date, 1),
						party: getParty(db),
						heroes: listCharacters(db, user).filter((c) => c.doc.kind === 'pc').length,
						groups: listGroups(db, user).map(({ id, name }) => ({ id, name }))
					}
				}
			: {})
	};
};
/** What fits in the month's table. */
const cell = (w: SeenWeather | undefined) => w && { name: w.name, band: w.band };

/** The month that was shown, when the form says which. */
function back({ url }: { url: URL }): string {
	const month = url.searchParams.get('month') ?? '';
	return `${resolve('/calendar')}${isMonth(month) ? `?month=${month}` : ''}`;
}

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
	open: action((db, user, f) => openCalendar(db, user, field(f, 'on') === 'yes')),
	remove: action((db, user) => removeCalendar(db, user)),
	party: action((db, user, f) =>
		saveParty(db, user, {
			...(field(f, 'group') ? { group: field(f, 'group') } : {}),
			people: number(field(f, 'people')),
			horses: number(field(f, 'horses')),
			rations: number(field(f, 'rations')),
			fodder: number(field(f, 'fodder'))
		})
	),
	noParty: action((db, user) => removeParty(db, user)),
	/** So many days on, or to a date, with everything that falls due until then. */
	pass: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const f = await request.formData();
		return act(() => {
			const was = field(f, 'was');
			const days = field(f, 'days');
			const since = field(f, 'since');
			beginPassage(getDb(), user, was, {
				...(days
					? { date: addDays(was.slice(0, 10), Number(days)), time: was.slice(11) }
					: { date: field(f, 'date'), time: field(f, 'time') }),
				...(since ? { since } : {})
			});
			return resolve('/calendar/pass');
		});
	},
	draw: weatherActions(back).draw,
	...historyActions(back)
};
