import { fail, redirect } from '@sveltejs/kit';
import { AuthError, createSession, findOpenInvite, redeemInvite } from '#lib/server/auth.ts';
import { getDb, setSessionCookie } from '#lib/server/app.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const invite = findOpenInvite(getDb(), params.token);
	return { valid: invite !== null, role: invite?.role ?? null };
};

export const actions: Actions = {
	default: async ({ params, request, cookies }) => {
		const form = await request.formData();
		const username = String(form.get('username') ?? '').trim();
		const displayName = String(form.get('displayName') ?? '').trim();
		const password = String(form.get('password') ?? '');
		const confirm = String(form.get('confirm') ?? '');
		if (password !== confirm) {
			return fail(400, { username, displayName, message: 'The passwords do not match.' });
		}
		try {
			const user = await redeemInvite(getDb(), params.token, { username, displayName, password });
			const { token, expiresAt } = createSession(getDb(), user.id);
			setSessionCookie(cookies, token, expiresAt);
		} catch (err) {
			if (err instanceof AuthError)
				return fail(400, { username, displayName, message: err.message });
			throw err;
		}
		redirect(303, '/');
	}
};
