import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { createGroup, listGroups } from '#lib/server/groups.ts';
import { act } from '#lib/server/respond.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const user = requireUser(locals.user, 'gm');
	return {
		groups: listGroups(getDb(), user).map((g) => ({
			id: g.id,
			name: g.name,
			notes: g.notes,
			total: g.members.reduce((n, m) => n + m.count, 0)
		}))
	};
};

export const actions: Actions = {
	create: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const name = String((await request.formData()).get('name') ?? '');
		return act(() => resolve('/groups/[id]', { id: createGroup(getDb(), user, name) }));
	}
};
