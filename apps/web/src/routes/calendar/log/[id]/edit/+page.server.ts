import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { readLog, listSubjects } from '#lib/server/log-form.ts';
import { getLogEntry, logVersions, putBackLog, saveLog } from '#lib/server/log.ts';
import { act, orError } from '#lib/server/respond.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user, 'gm');
	const db = getDb();
	const entry = orError(() => getLogEntry(db, user, params.id));
	return {
		entry,
		about: entry.links.map((l) => ({ ref: `${l.kind}:${l.id}`, name: l.name })),
		subjects: listSubjects(db, user),
		versions: logVersions(db, user, params.id)
	};
};

export const actions: Actions = {
	putBack: async ({ locals, params, request }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		return act(() => {
			const number = (name: string) => Number(form.get(name));
			putBackLog(getDb(), user, params.id, number('base'), number('revision'));
			return resolve('/calendar/log/[id]/edit', { id: params.id });
		});
	},
	save: async ({ locals, params, request }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		const input = readLog(form);
		return act(() => {
			saveLog(getDb(), user, params.id, Number(form.get('revision')), input);
			return `${resolve('/calendar/[date]', { date: input.date })}#${params.id}`;
		});
	}
};
