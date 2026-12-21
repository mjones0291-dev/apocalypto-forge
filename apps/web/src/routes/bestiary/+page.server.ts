import { blankSheet } from '@sw-char/engine';
import { fail } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { bestiary, bestiaryEntry } from '#lib/server/bestiary.ts';
import { blankCharacter, createCharacter } from '#lib/server/characters.ts';
import { act } from '#lib/server/respond.ts';
import { RULESET_ID } from '#lib/server/ruleset.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireUser(locals.user, 'gm');
	return {
		entries: bestiary.map(({ doc, ...e }) => ({ ...e, source: doc.source }))
	};
};

export const actions: Actions = {
	/** Put a profile on the roster, to use as it is or to change. */
	use: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const entry = bestiaryEntry(String((await request.formData()).get('id') ?? ''));
		if (!entry) return fail(400, { message: 'No such profile.' });
		return act(() =>
			resolve('/characters/[id]', { id: createCharacter(getDb(), user, entry.doc) })
		);
	},
	blank: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		const kind = String(form.get('kind') ?? '');
		if (!name || name.length > 120)
			return fail(400, { message: 'Give it a name; it can change later.' });
		return act(() => {
			const doc =
				kind === 'steps'
					? blankCharacter(name, 'npc')
					: blankSheet(name, RULESET_ID, kind === 'npc' ? 'npc' : 'monster');
			return resolve('/characters/[id]/edit', { id: createCharacter(getDb(), user, doc) });
		});
	}
};
