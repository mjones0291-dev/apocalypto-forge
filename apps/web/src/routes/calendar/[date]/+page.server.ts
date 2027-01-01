import { addDays, astronomicalDay, BAND_RULES, CONDITION_RULES, isDate } from '@sw-char/engine';
import { error } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { getCalendar, setClock } from '#lib/server/calendar.ts';
import { listSheets } from '#lib/server/communities.ts';
import { showRoll, whoRolls } from '#lib/server/day-roll.ts';
import { listGroups } from '#lib/server/groups.ts';
import { atHand } from '#lib/server/history.ts';
import { historyActions } from '#lib/server/history-form.ts';
import { logActions } from '#lib/server/log-form.ts';
import { listLog, seenLog } from '#lib/server/log.ts';
import { act, orError } from '#lib/server/respond.ts';
import { listWeather, seenWeather } from '#lib/server/weather.ts';
import { weatherActions } from '#lib/server/weather-form.ts';
import { ANY_PLAYER } from '#lib/server/world.ts';
import type { Actions, PageServerLoad } from './$types';

/** `?as=player` shows the GM what players get. */
export const load: PageServerLoad = ({ locals, params, url }) => {
	const user = requireUser(locals.user);
	const { date } = params;
	if (!isDate(date)) error(404, 'No such day.');
	const db = getDb();
	const preview = user.role === 'gm' && url.searchParams.get('as') === 'player';
	const reader = preview ? ANY_PLAYER : user;
	const gm = reader.role === 'gm';
	const calendar = getCalendar(db, reader);
	// The GM can read the log before there is a calendar.
	if (!calendar && !gm) error(404, 'The GM has not opened the calendar yet.');
	const day = calendar && astronomicalDay(calendar.station, date);
	const near = (n: number) => {
		const d = addDays(date, n);
		return isDate(d) ? d : undefined;
	};
	const entries = gm
		? listLog(db, user, { from: date, to: date })
		: seenLog(db, reader, { from: date, to: date });
	const weather = calendar && (gm ? listWeather(db, user, date, date).get(date) : undefined);
	const group = url.searchParams.get('group') ?? '';
	return {
		date,
		gm,
		preview,
		day,
		place: calendar?.station.name ?? '',
		today: calendar?.date === date,
		before: near(-1),
		after: near(1),
		entries,
		weather: gm ? weather : seenWeather(db, reader, date, date).get(date),
		...(gm
			? {
					open: calendar?.shared ?? false,
					was: calendar && `${calendar.date} ${calendar.time}`,
					/** A month begins for these with the new moon (Section 15). */
					months: day?.exact?.phase === 'new' ? listSheets(db, user) : [],
					hand: atHand(db, user),
					vigor: weather && {
						roll: showRoll(db, user, date),
						who: orError(() => whoRolls(db, user, group || undefined, weather.kind.band)),
						groups: listGroups(db, user).map(({ id, name }) => ({ id, name })),
						group,
						wet: CONDITION_RULES[weather.kind.condition].wet ?? 'dry',
						/** What counts at this temperature. */
						kit: BAND_RULES[weather.kind.band].risk === 'cold',
						dries: BAND_RULES[weather.kind.band].dries ?? false,
						fought: entries.some((e) => e.links.some((l) => l.kind === 'fight'))
					}
				}
			: {})
	};
};

const here = (date: string) => resolve('/calendar/[date]', { date });
const back = (event: { params: Partial<Record<string, string>> }) => here(event.params.date ?? '');
export const actions: Actions = {
	...logActions(back),
	...historyActions(back),
	...weatherActions(back),
	clock: async ({ locals, params, request }) => {
		const user = requireUser(locals.user, 'gm');
		const was = String((await request.formData()).get('was') ?? '');
		return act(() => {
			setClock(getDb(), user, was, { date: params.date, time: was.slice(11) });
			return here(params.date);
		});
	}
};
