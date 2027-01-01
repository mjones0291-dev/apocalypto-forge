import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { listCharacters } from '#lib/server/characters.ts';
import { deleteFight, getFight, renameFight } from '#lib/server/fights.ts';
import { logOf } from '#lib/server/log.ts';
import { listMaps } from '#lib/server/maps.ts';
import { act, orError } from '#lib/server/respond.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user, 'gm');
	const db = getDb();
	return {
		view: orError(() => getFight(db, user, params.id)),
		maps: listMaps(db, user),
		log: logOf(db, user, { kind: 'fight', id: params.id }),
		characters: listCharacters(db, user).map((c) => ({
			id: c.id,
			name: c.doc.name,
			pc: c.doc.kind === 'pc',
			wildCard: c.doc.wildCard
		}))
	};
};

export const actions: Actions = {
	rename: async ({ locals, params, request }) => {
		const user = requireUser(locals.user, 'gm');
		const name = String((await request.formData()).get('name') ?? '');
		return act(() => {
			renameFight(getDb(), user, params.id, name);
			return resolve('/fights/[id]', { id: params.id });
		});
	},
	remove: ({ locals, params }) => {
		const user = requireUser(locals.user, 'gm');
		return act(() => {
			deleteFight(getDb(), user, params.id);
			return resolve('/fights');
		});
	}
};
