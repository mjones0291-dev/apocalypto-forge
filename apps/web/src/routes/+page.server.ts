import { fail } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { listUsers } from '#lib/server/auth.ts';
import {
	blankCharacter,
	createCharacter,
	listCharacters,
	listRemoved,
	summarize,
	unremoveCharacter
} from '#lib/server/characters.ts';
import { listGroups } from '#lib/server/groups.ts';
import { act } from '#lib/server/respond.ts';
import { veteran, veterans } from '#lib/server/veterans.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	const gm = user.role === 'gm';
	return {
		characters: listCharacters(db, user).map(summarize),
		// An NPC's sheet is the GM's.
		veterans: veterans
			.filter((v) => gm || v.doc.kind === 'pc')
			.map((v) => ({ id: v.id, name: v.doc.name })),
		players: gm ? listUsers(db).map((u) => ({ id: u.id, name: u.displayName })) : [],
		removed: gm ? listRemoved(db, user) : [],
		groups: gm
			? listGroups(db, user).map((g) => ({
					id: g.id,
					name: g.name,
					members: g.members.map((m) => m.characterId)
				}))
			: []
	};
};

const owner = (form: FormData) => {
	const id = String(form.get('owner') ?? '');
	return id ? { ownerId: id } : {};
};

export const actions: Actions = {
	veteran: async ({ locals, request }) => {
		const user = requireUser(locals.user);
		const form = await request.formData();
		const v = veteran(String(form.get('veteran') ?? ''));
		if (!v || (v.doc.kind !== 'pc' && user.role !== 'gm'))
			return fail(400, { message: 'Choose a veteran.' });
		return act(() => {
			const id = createCharacter(getDb(), user, v.doc, { ...owner(form), veteran: v.id });
			return resolve('/characters/[id]', { id });
		});
	},
	create: async ({ locals, request }) => {
		const user = requireUser(locals.user);
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		if (!name) return fail(400, { message: 'Give the character a name; it can change later.' });
		const advances = Number(form.get('advances') ?? 0);
		if (!Number.isInteger(advances) || advances < 0 || advances > 100)
			return fail(400, { message: 'Choose a level from 0 to 100 Advances.' });
		return act(() => {
			const doc = blankCharacter(name, 'pc', advances);
			const id = createCharacter(getDb(), user, doc, owner(form));
			return resolve('/characters/[id]/edit', { id });
		});
	},
	unremove: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const id = String((await request.formData()).get('id') ?? '');
		return act(() => {
			unremoveCharacter(getDb(), user, id);
			return resolve('/');
		});
	}
};
