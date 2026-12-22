import { fail, redirect } from '@sveltejs/kit';
import { AuthError, createSession, findOpenReset, redeemReset } from '#lib/server/auth.ts';
import { getDb, loginThrottle, setSessionCookie } from '#lib/server/app.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => ({
	username: findOpenReset(getDb(), params.token)?.username ?? null
});

export const actions: Actions = {
	default: async ({ params, request, cookies, getClientAddress }) => {
		const form = await request.formData();
		const password = String(form.get('password') ?? '');
		if (password !== String(form.get('confirm') ?? ''))
			return fail(400, { message: 'The passwords do not match.' });
		try {
			const user = await redeemReset(getDb(), params.token, password);
			loginThrottle.clear(`${getClientAddress()}|${user.username.toLowerCase()}`);
			const { token, expiresAt } = createSession(getDb(), user.id);
			setSessionCookie(cookies, token, expiresAt);
		} catch (err) {
			if (err instanceof AuthError) return fail(400, { message: err.message });
			throw err;
		}
		redirect(303, '/');
	}
};
