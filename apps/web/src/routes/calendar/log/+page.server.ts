import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { getCalendar } from '#lib/server/calendar.ts';
import { logActions } from '#lib/server/log-form.ts';
import {
	listLog,
	listRemovedLog,
	purgeLog,
	seenLog,
	unremoveLog,
	type LogEntry,
	type SeenLogEntry
} from '#lib/server/log.ts';
import { act } from '#lib/server/respond.ts';
import { ANY_PLAYER } from '#lib/server/world.ts';
import type { Actions, PageServerLoad } from './$types';

/** `?q=` looks for words in all the reader may see; `?as=player` shows the GM what players get. */
export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	const preview = user.role === 'gm' && url.searchParams.get('as') === 'player';
	const reader = preview ? ANY_PLAYER : user;
	const gm = reader.role === 'gm';
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	const filter = q ? { words: q } : {};
	const entries = gm ? listLog(db, user, filter) : seenLog(db, reader, filter);

	/** The newest day first, and each day from its morning on. */
	const days: { date: string; entries: (SeenLogEntry | LogEntry)[] }[] = [];
	for (const e of entries) {
		if (days[0]?.date !== e.date) days.unshift({ date: e.date, entries: [] });
		days[0]!.entries.push(e);
	}
	return {
		gm,
		preview,
		q,
		days,
		open: getCalendar(db, user)?.shared ?? false,
		removed: gm ? listRemovedLog(db, user) : []
	};
};

export const actions: Actions = {
	...logActions(() => resolve('/calendar/log')),
	/** One that was removed, or all of them, for good. */
	purge: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const id = (await request.formData()).get('id');
		return act(() => {
			purgeLog(getDb(), user, id === null ? undefined : String(id));
			return resolve('/calendar/log');
		});
	},
	restore: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const id = String((await request.formData()).get('id') ?? '');
		return act(() => {
			unremoveLog(getDb(), user, id);
			return resolve('/calendar/log');
		});
	}
};
