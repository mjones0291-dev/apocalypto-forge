import { isDate } from '@sw-char/engine';
import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { getCalendar } from '#lib/server/calendar.ts';
import { readLog, readRef, listSubjects } from '#lib/server/log-form.ts';
import { fromFight, writeLog } from '#lib/server/log.ts';
import { act, orError } from '#lib/server/respond.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * `?date=` starts it on a day, `?about=entry:abc` with one thing it is about, and `?fight=` with
 * the record of a fight that is over. It is saved only when the GM says so.
 */
export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireUser(locals.user, 'gm');
	const db = getDb();
	const ask = (name: string) => url.searchParams.get(name) ?? '';
	const calendar = getCalendar(db, user);
	const fight = ask('fight') ? orError(() => fromFight(db, user, ask('fight'))) : undefined;
	const all = listSubjects(db, user);
	const ref = readRef(ask('about'));
	const about = all
		.flatMap((g) => g.all)
		.filter((s) =>
			fight
				? fight.links.some((l) => `${l.kind}:${l.id}` === s.ref)
				: ref && `${ref.kind}:${ref.id}` === s.ref
		);
	const date = isDate(ask('date')) ? ask('date') : (calendar?.date ?? '');
	return {
		entry: {
			date,
			// For something happening now; a day looked up in the calendar may be another.
			...(calendar && date === calendar.date ? { time: calendar.time } : {}),
			title: fight?.title ?? '',
			text: fight?.text ?? '',
			gmNotes: fight?.gmNotes ?? '',
			shared: false
		},
		fromFight: Boolean(fight),
		about,
		subjects: all
	};
};

export const actions: Actions = {
	default: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const input = readLog(await request.formData());
		return act(() => {
			const id = writeLog(getDb(), user, input);
			return `${resolve('/calendar/[date]', { date: input.date })}#${id}`;
		});
	}
};
