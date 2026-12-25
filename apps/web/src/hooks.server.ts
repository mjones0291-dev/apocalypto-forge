import { redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { config } from '#lib/server/config.ts';
import { clearSessionCookie, getDb, setSessionCookie } from '#lib/server/app.ts';
import {
	SESSION_COOKIE,
	bootstrapGm,
	purgeExpiredSessions,
	validateSession
} from '#lib/server/auth.ts';
import { sweep } from '#lib/server/pictures.ts';

export const init: ServerInit = async () => {
	const db = getDb();
	purgeExpiredSessions(db);
	sweep(db);
	const result = await bootstrapGm(db, config.gmBootstrap);
	if (result === 'created') console.log(`Created GM account "${config.gmBootstrap.username}".`);
	if (result === 'unconfigured') {
		console.warn('No GM account exists and GM_BOOTSTRAP_USERNAME/PASSWORD are not set.');
	}
};

/** Paths reachable without signing in. */
const PUBLIC = [
	/^\/login\/?$/,
	/^\/invite\/[^/]+\/?$/,
	/^\/reset\/[^/]+\/?$/,
	/^\/healthz\/?$/,
	/^\/(favicon\.ico|robots\.txt)$/
];

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.user = null;
	const token = event.cookies.get(SESSION_COOKIE);
	if (token) {
		const session = validateSession(getDb(), token);
		if (session) {
			event.locals.user = session.user;
			if (session.renewed) setSessionCookie(event.cookies, token, session.expiresAt);
		} else {
			clearSessionCookie(event.cookies);
		}
	}

	const path = event.url.pathname;
	const isPublic = PUBLIC.some((re) => re.test(path));
	if (!event.locals.user && !isPublic) {
		if (event.request.method === 'GET') redirect(303, '/login');
		return new Response('Sign in required', { status: 401 });
	}

	const response = await resolve(event);
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'same-origin');
	return response;
};
