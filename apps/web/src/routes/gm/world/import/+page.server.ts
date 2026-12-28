import { fail } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { planImport, runImport } from '#lib/server/world-import.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireUser(locals.user, 'gm');
};

/** The file goes back to the page with the plan, and comes again with what was ticked. */
export const actions: Actions = {
	look: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const file = (await request.formData()).get('file');
		if (!(file instanceof File) || !file.size) return fail(400, { message: 'Choose a file.' });
		const json = await file.text();
		try {
			return { json, plan: planImport(getDb(), user, json) };
		} catch (err) {
			if (err instanceof CharacterError) return fail(err.status, { message: err.message });
			throw err;
		}
	},
	take: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		const json = String(form.get('json') ?? '');
		try {
			const done = runImport(getDb(), user, json, form.getAll('key').map(String));
			return { done };
		} catch (err) {
			if (err instanceof CharacterError) return fail(err.status, { message: err.message });
			throw err;
		}
	}
};
