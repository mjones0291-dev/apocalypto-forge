import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { readLog, listSubjects } from '#lib/server/log-form.ts';
import { getLogEntry, saveLog } from '#lib/server/log.ts';
import { act, orError } from '#lib/server/respond.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user, 'gm');
	const db = getDb();
	const entry = orError(() => getLogEntry(db, user, params.id));
	return {
		entry,
		about: entry.links.map((l) => ({ ref: `${l.kind}:${l.id}`, name: l.name })),
		subjects: listSubjects(db, user)
	};
};

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		const input = readLog(form);
		return act(() => {
			saveLog(getDb(), user, params.id, Number(form.get('revision')), input);
			return `${resolve('/calendar/[date]', { date: input.date })}#${params.id}`;
		});
	}
};
