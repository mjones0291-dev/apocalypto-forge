import { resolve } from '$app/paths';
import {
	aiSettings,
	checkKey,
	MAX_LIMIT,
	MAX_NOTES,
	PLAYER_DAILY,
	saveAiSettings,
	spending,
	type Access
} from '#lib/server/ai.ts';
import { getDb, requireUser } from '#lib/server/app.ts';
import { config } from '#lib/server/config.ts';
import { act } from '#lib/server/respond.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireUser(locals.user, 'gm');
	const db = getDb();
	return {
		key: !!config.anthropicKey,
		settings: aiSettings(db),
		spending: spending(db),
		daily: PLAYER_DAILY,
		maxLimit: MAX_LIMIT,
		maxNotes: MAX_NOTES
	};
};

export const actions: Actions = {
	save: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		const field = (name: string) => String(form.get(name) ?? '');
		return act(() => {
			saveAiSettings(getDb(), user, {
				access: field('access') as Access,
				monthlyLimit: field('limit').trim() ? Number(field('limit')) : NaN,
				playerNotes: field('playerNotes'),
				gmNotes: field('gmNotes')
			});
			return resolve('/gm/ai');
		});
	},
	check: async ({ locals }) => {
		const wrong = await checkKey(requireUser(locals.user, 'gm'));
		return { checked: wrong ?? 'The key works.', ok: !wrong };
	}
};
