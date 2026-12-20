import path from 'node:path';
import { error, redirect, type Cookies } from '@sveltejs/kit';
import { config } from './config.ts';
import { openDb, type Db } from './db.ts';
import { SESSION_COOKIE, Throttle, type Role, type SessionUser } from './auth.ts';

/** The process-wide database, opened on first use. */
let db: Db | null = null;
export function getDb(): Db {
	db ??= openDb(path.join(config.dataDir, 'forge.db'));
	return db;
}

export const loginThrottle = new Throttle();

export function setSessionCookie(cookies: Cookies, token: string, expiresAt: number): void {
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: config.secureCookies,
		expires: new Date(expiresAt)
	});
}

export function clearSessionCookie(cookies: Cookies): void {
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

/** Require a signed-in user, optionally with a role; redirect to login otherwise. */
export function requireUser(user: SessionUser | null, role?: Role): SessionUser {
	if (!user) redirect(303, '/login');
	if (role && user.role !== role) error(403, 'This page is for the GM only.');
	return user;
}
