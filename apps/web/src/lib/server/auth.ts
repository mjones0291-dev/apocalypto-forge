import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { transaction, type Db } from './db.ts';

/**
 * Invite-only accounts, two roles, database sessions.
 * Session, invite and password reset tokens are random; only their SHA-256 is stored, so a leaked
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
const RESET_TTL = 7 * DAY;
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
	validatePassword(u.password);
}

function validatePassword(password: string): void {
	if (password.length < MIN_PASSWORD) {
		throw new AuthError(`Passwords must be at least ${MIN_PASSWORD} characters.`);
	}
}

export async function createUser(db: Db, u: NewUser): Promise<SessionUser> {
	validateNewUser(u);
	return insertUser(db, u, await hash(u.password));
}

function insertUser(db: Db, u: NewUser, passwordHash: string, inviteId?: string): SessionUser {
	const exists = db.prepare('SELECT 1 FROM users WHERE username = ?').get(u.username);
	if (exists) throw new AuthError('That username is taken.');
	const id = randomUUID();
	const displayName = u.displayName.trim();
	db.prepare(
		`INSERT INTO users (id, username, display_name, password_hash, role, created_at, invite_id)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`
	).run(id, u.username, displayName, passwordHash, u.role, Date.now(), inviteId ?? null);
	return { id, username: u.username, displayName, role: u.role };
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
		.prepare(
			'SELECT id, username, display_name, password_hash, role FROM users WHERE username = ? AND removed_at IS NULL'
		)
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
	const gm = db
		.prepare("SELECT 1 FROM users WHERE role = 'gm' AND removed_at IS NULL LIMIT 1")
		.get();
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
			 FROM sessions s JOIN users u ON u.id = s.user_id
			 WHERE s.id = ? AND u.removed_at IS NULL`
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

export interface Invite {
	id: string;
	role: Role;
	note: string;
	/** For a whole group: any number of players, until it is closed. */
	many: boolean;
	/** When it stops working by itself, which one for a group does not. */
	expiresAt: number | null;
	open: boolean;
	/** Who made an account with it. */
	joined: string[];
}

export function createInvite(
	db: Db,
	createdBy: string,
	role: Role,
	note: string,
	{ now = Date.now(), many = false } = {}
) {
	// Anyone may pass a group's link on, so it never makes a GM.
	if (many && role === 'gm') throw new AuthError('A GM is invited alone.');
	const token = newToken();
	const expiresAt = now + INVITE_TTL;
	db.prepare(
		`INSERT INTO invites (id, role, note, created_by, created_at, expires_at, many)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`
	).run(hashToken(token), role, note.slice(0, 120), createdBy, now, expiresAt, many ? 1 : 0);
	return { token, expiresAt: many ? null : expiresAt };
}

const OPEN = 'used_at IS NULL AND closed_at IS NULL AND (many = 1 OR expires_at > ?)';

/** An invite that can still be redeemed, or null. */
export function findOpenInvite(db: Db, token: string, now = Date.now()) {
	const row = db
		.prepare(`SELECT id, role, many FROM invites WHERE id = ? AND ${OPEN}`)
		.get(hashToken(token), now) as { id: string; role: Role; many: number } | undefined;
	return row ? { id: row.id, role: row.role, many: row.many === 1 } : null;
}

export async function redeemInvite(
	db: Db,
	token: string,
	u: Omit<NewUser, 'role'>,
	now = Date.now()
): Promise<SessionUser> {
	const open = () => {
		const invite = findOpenInvite(db, token, now);
		if (!invite) throw new AuthError('This invitation has expired or no longer works.');
		return invite;
	};
	validateNewUser({ ...u, role: open().role });
	const passwordHash = await hash(u.password);
	return transaction(db, () => {
		// Look again: someone else may have used it, or the GM closed it, in the meantime.
		const invite = open();
		const user = insertUser(db, { ...u, role: invite.role }, passwordHash, invite.id);
		if (!invite.many)
			db.prepare('UPDATE invites SET used_at = ?, used_by = ? WHERE id = ?').run(
				now,
				user.id,
				invite.id
			);
		return user;
	});
}

export function listInvites(db: Db, now = Date.now()): Invite[] {
	const rows = db
		.prepare(`SELECT *, ${OPEN} AS open FROM invites ORDER BY created_at DESC`)
		.all(now) as unknown as {
		id: string;
		role: Role;
		note: string;
		many: number;
		expires_at: number;
		open: number;
	}[];
	const joined = db.prepare(
		'SELECT display_name AS name, removed_at FROM users WHERE invite_id = ? ORDER BY created_at'
	);
	return rows.map((r) => ({
		id: r.id,
		role: r.role,
		note: r.note,
		many: r.many === 1,
		expiresAt: r.many ? null : r.expires_at,
		open: r.open === 1,
		joined: (joined.all(r.id) as { name: string; removed_at: number | null }[]).map(
			(u) => u.name + (u.removed_at === null ? '' : ' (removed)')
		)
	}));
}

/** Stop an invitation working. Accounts made with it stay, and so does the record of who joined. */
export function closeInvite(db: Db, inviteId: string, now = Date.now()): void {
	db.prepare(
		`DELETE FROM invites WHERE id = ? AND used_at IS NULL
		 AND NOT EXISTS (SELECT 1 FROM users WHERE invite_id = invites.id)`
	).run(inviteId);
	db.prepare('UPDATE invites SET closed_at = ? WHERE id = ? AND closed_at IS NULL').run(
		now,
		inviteId
	);
}

export interface Account extends SessionUser {
	createdAt: number;
	/** Characters on the roster, and vehicles on their list. */
	characters: number;
	vehicles: number;
}

export function listUsers(db: Db): Account[] {
	return (
		db
			.prepare(
				`SELECT u.*, (SELECT COUNT(*) FROM characters c
					WHERE c.owner_id = u.id AND c.deleted_at IS NULL) AS characters,
				 (SELECT COUNT(*) FROM vehicles v
					WHERE v.owner_id = u.id AND v.deleted_at IS NULL) AS vehicles
				 FROM users u WHERE u.removed_at IS NULL ORDER BY u.created_at`
			)
			.all() as unknown as (UserRow & {
			created_at: number;
			characters: number;
			vehicles: number;
		})[]
	).map((r) => ({
		...toSessionUser(r),
		createdAt: r.created_at,
		characters: r.characters,
		vehicles: r.vehicles
	}));
}

/**
 * Close someone's account for good. They are signed out at once and their username is free again.
 * Their characters and vehicles pass to the GM who did it, and leave the lists if asked, where the
 * GM can bring them back. Returns the name of whoever it was.
 */
export function removeUser(
	db: Db,
	by: SessionUser,
	id: string,
	{ shelve = false, now = Date.now() } = {}
): string {
	if (by.role !== 'gm') throw new AuthError('Only a GM can remove an account.');
	// So there is always a GM left.
	if (id === by.id) throw new AuthError('You cannot remove your own account.');
	const user = db
		.prepare('SELECT display_name FROM users WHERE id = ? AND removed_at IS NULL')
		.get(id) as { display_name: string } | undefined;
	if (!user) throw new AuthError('No such account.');
	transaction(db, () => {
		for (const table of ['characters', 'vehicles']) {
			if (shelve)
				db.prepare(
					`UPDATE ${table} SET deleted_at = ? WHERE owner_id = ? AND deleted_at IS NULL`
				).run(now, id);
			db.prepare(`UPDATE ${table} SET owner_id = ? WHERE owner_id = ?`).run(by.id, id);
		}
		db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
		db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(id);
		// No username may contain a colon, so this one can never be asked for.
		db.prepare(
			"UPDATE users SET removed_at = ?, username = 'removed:' || id, password_hash = '' WHERE id = ?"
		).run(now, id);
	});
	return user.display_name;
}

// ---- password resets --------------------------------------------------------

/**
 * A link with which the holder chooses a new password for one account. The old password goes on
 * working until then. A new link replaces the last one.
 */
export function createReset(db: Db, userId: string, now = Date.now()) {
	const user = db
		.prepare('SELECT display_name FROM users WHERE id = ? AND removed_at IS NULL')
		.get(userId) as { display_name: string } | undefined;
	if (!user) throw new AuthError('No such account.');
	const token = newToken();
	const expiresAt = now + RESET_TTL;
	db.prepare(
		`INSERT INTO password_resets (user_id, id, expires_at) VALUES (?, ?, ?)
		 ON CONFLICT (user_id) DO UPDATE SET id = excluded.id, expires_at = excluded.expires_at`
	).run(userId, hashToken(token), expiresAt);
	return { token, expiresAt, name: user.display_name };
}

/** The account a link is for, or null when it no longer works. */
export function findOpenReset(db: Db, token: string, now = Date.now()): SessionUser | null {
	const row = db
		.prepare(
			`SELECT u.* FROM password_resets r JOIN users u ON u.id = r.user_id
			 WHERE r.id = ? AND r.expires_at > ?`
		)
		.get(hashToken(token), now) as UserRow | undefined;
	return row ? toSessionUser(row) : null;
}

/** Set the new password, use up the link and sign the account out everywhere. */
export async function redeemReset(
	db: Db,
	token: string,
	password: string,
	now = Date.now()
): Promise<SessionUser> {
	const gone = 'This link has expired or has already been used.';
	if (!findOpenReset(db, token, now)) throw new AuthError(gone);
	validatePassword(password);
	const passwordHash = await hash(password);
	// Look again: the link may have been used, replaced or cancelled in the meantime.
	const user = findOpenReset(db, token, now);
	if (!user) throw new AuthError(gone);
	transaction(db, () => {
		db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id);
		db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, user.id);
		db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
	});
	return user;
}

export function cancelReset(db: Db, userId: string): void {
	db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(userId);
}

/** When each account's open link expires, by account. */
export function openResets(db: Db, now = Date.now()): Record<string, number> {
	const rows = db
		.prepare('SELECT user_id, expires_at FROM password_resets WHERE expires_at > ?')
		.all(now) as unknown as { user_id: string; expires_at: number }[];
	return Object.fromEntries(rows.map((r) => [r.user_id, r.expires_at]));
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
