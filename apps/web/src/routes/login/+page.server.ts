import { fail, redirect } from '@sveltejs/kit';
import { checkPassword, createSession } from '#lib/server/auth.ts';
import { getDb, loginThrottle, setSessionCookie } from '#lib/server/app.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.user) redirect(303, '/');
};

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress }) => {
		const form = await request.formData();
		const username = String(form.get('username') ?? '').trim();
		const password = String(form.get('password') ?? '');
		const key = `${getClientAddress()}|${username.toLowerCase()}`;

		if (loginThrottle.blocked(key)) {
			return fail(429, { username, message: 'Too many failed attempts. Try again in 15 minutes.' });
		}
		const user = username && password ? await checkPassword(getDb(), username, password) : null;
		if (!user) {
			loginThrottle.fail(key);
			return fail(400, { username, message: 'Wrong username or password.' });
		}
		loginThrottle.clear(key);
		const { token, expiresAt } = createSession(getDb(), user.id);
		setSessionCookie(cookies, token, expiresAt);
		redirect(303, '/');
	}
};
