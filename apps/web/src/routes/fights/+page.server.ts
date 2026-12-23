import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { listCharacters } from '#lib/server/characters.ts';
import { createFight, gmBennies, listFights, newSession, type Who } from '#lib/server/fights.ts';
import { listGroups } from '#lib/server/groups.ts';
import { act } from '#lib/server/respond.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const user = requireUser(locals.user, 'gm');
	const db = getDb();
	return {
		fights: listFights(db, user),
		pool: gmBennies(db),
		groups: listGroups(db, user)
			.filter((g) => g.members.length)
			.map((g) => ({
				id: g.id,
				name: g.name,
				total: g.members.reduce((n, m) => n + m.count, 0)
			})),
		characters: listCharacters(db, user).map((c) => ({
			id: c.id,
			name: c.doc.name,
			pc: c.doc.kind === 'pc',
			wildCard: c.doc.wildCard
		}))
	};
};

export const actions: Actions = {
	/** `count:<id>`, `side:<id>` and `keep:<id>` say how each ticked character comes. */
	create: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		const who = form.getAll('character').map((c): Who => {
			const id = String(c);
			return {
				characterId: id,
				count: Number(form.get(`count:${id}`) ?? 1),
				side: String(form.get(`side:${id}`) ?? 'heroes') as Who['side'],
				keep: form.has(`keep:${id}`)
			};
		});
		const group = String(form.get('group') ?? '') || undefined;
		return act(() => {
			const id = createFight(getDb(), user, String(form.get('name') ?? ''), who, group);
			return resolve('/fights/[id]', { id });
		});
	},
	session: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const pool = String((await request.formData()).get('pool') ?? '').trim();
		return act(() => {
			newSession(getDb(), user, pool ? Number(pool) : NaN);
			return resolve('/fights');
		});
	}
};
