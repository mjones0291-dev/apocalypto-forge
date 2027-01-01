import { addDays, astronomicalDay, isDate } from '@sw-char/engine';
import { error } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { getCalendar, setClock } from '#lib/server/calendar.ts';
import { listSheets } from '#lib/server/communities.ts';
import { logActions } from '#lib/server/log-form.ts';
import { listLog, seenLog } from '#lib/server/log.ts';
import { act } from '#lib/server/respond.ts';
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
	return {
		date,
		gm,
		preview,
		day,
		place: calendar?.station.name ?? '',
		today: calendar?.date === date,
		before: near(-1),
		after: near(1),
		entries: gm
			? listLog(db, user, { from: date, to: date })
			: seenLog(db, reader, { from: date, to: date }),
		...(gm
			? {
					open: calendar?.shared ?? false,
					was: calendar && `${calendar.date} ${calendar.time}`,
					/** A month begins for these with the new moon (Section 15). */
					months: day?.exact?.phase === 'new' ? listSheets(db, user) : []
				}
			: {})
	};
};

const here = (date: string) => resolve('/calendar/[date]', { date });
export const actions: Actions = {
	...logActions((event) => here(event.params.date ?? '')),
	clock: async ({ locals, params, request }) => {
		const user = requireUser(locals.user, 'gm');
		const was = String((await request.formData()).get('was') ?? '');
		return act(() => {
			setClock(getDb(), user, was, { date: params.date, time: was.slice(11) });
			return here(params.date);
		});
	}
};
