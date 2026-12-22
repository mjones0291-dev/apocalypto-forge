import { fail } from '@sveltejs/kit';
import {
	AuthError,
	cancelReset,
	closeInvite,
	createInvite,
	createReset,
	listInvites,
	listUsers,
	openResets,
	removeUser
} from '#lib/server/auth.ts';
import { getDb, requireUser } from '#lib/server/app.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const me = requireUser(locals.user, 'gm');
	const db = getDb();
	return {
		me: me.id,
		users: listUsers(db),
		invites: listInvites(db),
		resets: openResets(db)
	};
};

export const actions: Actions = {
	invite: async ({ locals, request, url }) => {
		const gm = requireUser(locals.user, 'gm');
		const form = await request.formData();
		const kind = form.get('kind');
		const note = String(form.get('note') ?? '').trim();
		const { token, expiresAt } = createInvite(
			getDb(),
			gm.id,
			kind === 'gm' ? 'gm' : 'player',
			note,
			{ many: kind === 'group' }
		);
		// The link is shown once; only its hash is stored.
		return { link: `${url.origin}/invite/${token}`, expiresAt, note };
	},
	close: async ({ locals, request }) => {
		requireUser(locals.user, 'gm');
		const id = String((await request.formData()).get('id') ?? '');
		if (!id) return fail(400, { message: 'No invitation given.' });
		closeInvite(getDb(), id);
		return { closed: true };
	},
	remove: async ({ locals, request }) => {
		const gm = requireUser(locals.user, 'gm');
		const form = await request.formData();
		try {
			const name = removeUser(getDb(), gm, String(form.get('id') ?? ''), {
				shelve: form.get('shelve') === 'on'
			});
			return { removed: name };
		} catch (err) {
			if (err instanceof AuthError) return fail(400, { message: err.message });
			throw err;
		}
	},
	reset: async ({ locals, request, url }) => {
		requireUser(locals.user, 'gm');
		const id = String((await request.formData()).get('id') ?? '');
		try {
			const { token, expiresAt, name } = createReset(getDb(), id);
			return { resetLink: `${url.origin}/reset/${token}`, expiresAt, name };
		} catch (err) {
			if (err instanceof AuthError) return fail(400, { message: err.message });
			throw err;
		}
	},
	cancelReset: async ({ locals, request }) => {
		requireUser(locals.user, 'gm');
		cancelReset(getDb(), String((await request.formData()).get('id') ?? ''));
		return { cancelled: true };
	}
};
