import { fail } from '@sveltejs/kit';
import { createInvite, listInvites, listUsers, revokeInvite, type Role } from '#lib/server/auth.ts';
import { getDb, requireUser } from '#lib/server/app.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireUser(locals.user, 'gm');
	const db = getDb();
	return { users: listUsers(db), invites: listInvites(db), now: Date.now() };
};

export const actions: Actions = {
	invite: async ({ locals, request, url }) => {
		const gm = requireUser(locals.user, 'gm');
		const form = await request.formData();
		const role = (form.get('role') === 'gm' ? 'gm' : 'player') satisfies Role;
		const note = String(form.get('note') ?? '').trim();
		const { token, expiresAt } = createInvite(getDb(), gm.id, role, note);
		// The link is shown once; only its hash is stored.
		return { link: `${url.origin}/invite/${token}`, expiresAt, note };
	},
	revoke: async ({ locals, request }) => {
		requireUser(locals.user, 'gm');
		const id = String((await request.formData()).get('id') ?? '');
		if (!id) return fail(400, { message: 'No invitation given.' });
		revokeInvite(getDb(), id);
		return { revoked: true };
	}
};
