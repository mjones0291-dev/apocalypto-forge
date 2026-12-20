import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { Db } from './db.ts';

/**
 * Invite-only accounts, two roles, database sessions.
 * Session and invite tokens are random; only their SHA-256 is stored, so a leaked
 * database does not leak a usable token.
 */

export type Role = 'gm' | 'player';

export interface SessionUser {
	id: string;
	username: string;
	displayName: string;
	role: Role;
}

export const SESSION_COOKIE = 'forge_session';
const DAY = 24 * 60 * 60 * 1000;
export const SESSION_TTL = 30 * DAY;
const INVITE_TTL = 7 * DAY;
export const MIN_PASSWORD = 10;

export function newToken(): string {
	return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

// ---- users ----------------------------------------------------------------

export interface NewUser {
	username: string;
	displayName: string;
	password: string;
	role: Role;
}

export class AuthError extends Error {}

export function validateNewUser(u: NewUser): void {
	if (!/^[a-z0-9_.-]{2,32}$/i.test(u.username)) {
		throw new AuthError('Usernames are 2–32 letters, digits, dots, dashes or underscores.');
	}
	if (u.displayName.trim().length < 1 || u.displayName.length > 64) {
		throw new AuthError('Display name must be 1–64 characters.');
	}
	if (u.password.length < MIN_PASSWORD) {
		throw new AuthError(`Passwords must be at least ${MIN_PASSWORD} characters.`);
	}
}

export async function createUser(db: Db, u: NewUser): Promise<SessionUser> {
	validateNewUser(u);
	const exists = db.prepare('SELECT 1 FROM users WHERE username = ?').get(u.username);
	if (exists) throw new AuthError('That username is taken.');
	const id = randomUUID();
	db.prepare(
		'INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
	).run(id, u.username, u.displayName.trim(), await hash(u.password), u.role, Date.now());
	return { id, username: u.username, displayName: u.displayName.trim(), role: u.role };
}

interface UserRow {
	id: string;
	username: string;
	display_name: string;
	password_hash: string;
	role: Role;
}

function toSessionUser(r: UserRow): SessionUser {
	return { id: r.id, username: r.username, displayName: r.display_name, role: r.role };
}

// A real hash to verify against when the username is unknown, so a failed login takes
// the same time whether or not the account exists.
let dummyHash: Promise<string> | null = null;

export async function checkPassword(
	db: Db,
	username: string,
	password: string
): Promise<SessionUser | null> {
	const row = db
		.prepare('SELECT id, username, display_name, password_hash, role FROM users WHERE username = ?')
		.get(username) as UserRow | undefined;
	if (!row) {
		dummyHash ??= hash('not-a-real-password');
		await verify(await dummyHash, password);
		return null;
	}
	return (await verify(row.password_hash, password)) ? toSessionUser(row) : null;
}

/** Create the GM from the bootstrap settings if the database has no GM yet. */
export async function bootstrapGm(
	db: Db,
	creds: { username: string; password: string }
): Promise<'created' | 'exists' | 'unconfigured'> {
	const gm = db.prepare("SELECT 1 FROM users WHERE role = 'gm' LIMIT 1").get();
	if (gm) return 'exists';
	if (!creds.username || !creds.password) return 'unconfigured';
	await createUser(db, {
		username: creds.username,
		displayName: 'Game Master',
		password: creds.password,
		role: 'gm'
	});
	return 'created';
}

// ---- sessions -------------------------------------------------------------

export function createSession(db: Db, userId: string, now = Date.now()) {
	const token = newToken();
	const expiresAt = now + SESSION_TTL;
	db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(
		hashToken(token),
		userId,
		expiresAt
	);
	return { token, expiresAt };
}

/**
 * Look up a session token. Expired sessions are deleted. A session in the second half
 * of its life is extended, and the new expiry is returned so the cookie can be renewed.
 */
export function validateSession(
	db: Db,
	token: string,
	now = Date.now()
): { user: SessionUser; expiresAt: number; renewed: boolean } | null {
	const id = hashToken(token);
	const row = db
		.prepare(
			`SELECT s.expires_at, u.id, u.username, u.display_name, u.password_hash, u.role
			 FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`
		)
		.get(id) as (UserRow & { expires_at: number }) | undefined;
	if (!row) return null;
	if (row.expires_at <= now) {
		db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
		return null;
	}
	let expiresAt = row.expires_at;
	let renewed = false;
	if (expiresAt - now < SESSION_TTL / 2) {
		expiresAt = now + SESSION_TTL;
		db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(expiresAt, id);
		renewed = true;
	}
	return { user: toSessionUser(row), expiresAt, renewed };
}

export function deleteSession(db: Db, token: string): void {
	db.prepare('DELETE FROM sessions WHERE id = ?').run(hashToken(token));
}

export function purgeExpiredSessions(db: Db, now = Date.now()): void {
	db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
}

// ---- invites --------------------------------------------------------------

export interface InviteRow {
	id: string;
	role: Role;
	note: string;
	created_at: number;
	expires_at: number;
	used_at: number | null;
	used_by_name: string | null;
}

export function createInvite(
	db: Db,
	createdBy: string,
	role: Role,
	note: string,
	now = Date.now()
) {
	const token = newToken();
	db.prepare(
		'INSERT INTO invites (id, role, note, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
	).run(hashToken(token), role, note.slice(0, 120), createdBy, now, now + INVITE_TTL);
	return { token, expiresAt: now + INVITE_TTL };
}

/** An invite that can still be redeemed, or null. */
export function findOpenInvite(db: Db, token: string, now = Date.now()) {
	const row = db
		.prepare('SELECT id, role, note, expires_at, used_at FROM invites WHERE id = ?')
		.get(hashToken(token)) as
		| { id: string; role: Role; note: string; expires_at: number; used_at: number | null }
		| undefined;
	if (!row || row.used_at !== null || row.expires_at <= now) return null;
	return row;
}

export async function redeemInvite(
	db: Db,
	token: string,
	u: Omit<NewUser, 'role'>,
	now = Date.now()
): Promise<SessionUser> {
	const invite = findOpenInvite(db, token, now);
	if (!invite) throw new AuthError('This invitation has expired or has already been used.');
	validateNewUser({ ...u, role: invite.role });
	// Claim the invite first, so two people racing on one link cannot both use it.
	const claimed = db
		.prepare('UPDATE invites SET used_at = ? WHERE id = ? AND used_at IS NULL')
		.run(now, invite.id);
	if (claimed.changes !== 1) throw new AuthError('This invitation has already been used.');
	try {
		const user = await createUser(db, { ...u, role: invite.role });
		db.prepare('UPDATE invites SET used_by = ? WHERE id = ?').run(user.id, invite.id);
		return user;
	} catch (err) {
		db.prepare('UPDATE invites SET used_at = NULL WHERE id = ?').run(invite.id);
		throw err;
	}
}

export function listInvites(db: Db): InviteRow[] {
	return db
		.prepare(
			`SELECT i.id, i.role, i.note, i.created_at, i.expires_at, i.used_at, u.display_name AS used_by_name
			 FROM invites i LEFT JOIN users u ON u.id = i.used_by ORDER BY i.created_at DESC`
		)
		.all() as unknown as InviteRow[];
}

export function revokeInvite(db: Db, inviteId: string): void {
	db.prepare('DELETE FROM invites WHERE id = ? AND used_at IS NULL').run(inviteId);
}

export function listUsers(db: Db): (SessionUser & { createdAt: number })[] {
	return (
		db
			.prepare(
				'SELECT id, username, display_name, password_hash, role, created_at FROM users ORDER BY created_at'
			)
			.all() as unknown as (UserRow & { created_at: number })[]
	).map((r) => ({ ...toSessionUser(r), createdAt: r.created_at }));
}

// ---- login throttling -----------------------------------------------------

/** Per-key sliding window: at most `limit` failures per `windowMs`. In memory, one machine. */
export class Throttle {
	private failures = new Map<string, number[]>();
	constructor(
		private limit = 8,
		private windowMs = 15 * 60 * 1000
	) {}
	blocked(key: string, now = Date.now()): boolean {
		return this.recent(key, now).length >= this.limit;
	}
	fail(key: string, now = Date.now()): void {
		const list = this.recent(key, now);
		list.push(now);
		this.failures.set(key, list);
	}
	clear(key: string): void {
		this.failures.delete(key);
	}
	private recent(key: string, now: number): number[] {
		return (this.failures.get(key) ?? []).filter((t) => now - t < this.windowMs);
	}
}
