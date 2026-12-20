import { beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from './db.ts';
import {
	AuthError,
	SESSION_TTL,
	Throttle,
	bootstrapGm,
	checkPassword,
	createInvite,
	createSession,
	createUser,
	deleteSession,
	findOpenInvite,
	hashToken,
	listInvites,
	redeemInvite,
	validateSession
} from './auth.ts';

let db: Db;
beforeEach(() => {
	db = openDb(':memory:');
});

const player = { username: 'will', displayName: 'Will', password: 'long-enough-pw' };

describe('users and passwords', () => {
	it('stores a hash, not the password, and checks it', async () => {
		await createUser(db, { ...player, role: 'player' });
		const row = db.prepare('SELECT password_hash FROM users').get() as { password_hash: string };
		expect(row.password_hash).not.toContain(player.password);
		expect(await checkPassword(db, 'WILL', player.password)).toMatchObject({ role: 'player' });
		expect(await checkPassword(db, 'will', 'wrong-password')).toBeNull();
		expect(await checkPassword(db, 'nobody', player.password)).toBeNull();
	});

	it('rejects short passwords and duplicate usernames', async () => {
		await expect(createUser(db, { ...player, password: 'short', role: 'player' })).rejects.toThrow(
			AuthError
		);
		await createUser(db, { ...player, role: 'player' });
		await expect(createUser(db, { ...player, role: 'player' })).rejects.toThrow('taken');
	});

	it('bootstraps one GM, once, and only when configured', async () => {
		expect(await bootstrapGm(db, { username: '', password: '' })).toBe('unconfigured');
		expect(await bootstrapGm(db, { username: 'gm', password: 'gm-password-1' })).toBe('created');
		expect(await bootstrapGm(db, { username: 'gm2', password: 'gm-password-2' })).toBe('exists');
	});
});

describe('sessions', () => {
	it('stores only the token hash and validates the token', async () => {
		const u = await createUser(db, { ...player, role: 'player' });
		const { token } = createSession(db, u.id, 1_000);
		expect(db.prepare('SELECT 1 FROM sessions WHERE id = ?').get(token)).toBeUndefined();
		expect(db.prepare('SELECT 1 FROM sessions WHERE id = ?').get(hashToken(token))).toBeDefined();
		expect(validateSession(db, token, 2_000)?.user.username).toBe('will');
		expect(validateSession(db, 'forged', 2_000)).toBeNull();
	});

	it('extends a session past half its life and expires an old one', async () => {
		const u = await createUser(db, { ...player, role: 'player' });
		const { token } = createSession(db, u.id, 0);
		expect(validateSession(db, token, 1)?.renewed).toBe(false);
		const late = SESSION_TTL * 0.75;
		const renewed = validateSession(db, token, late);
		expect(renewed?.renewed).toBe(true);
		expect(renewed?.expiresAt).toBe(late + SESSION_TTL);
		expect(validateSession(db, token, late + SESSION_TTL + 1)).toBeNull();
	});

	it('signs out', async () => {
		const u = await createUser(db, { ...player, role: 'player' });
		const { token } = createSession(db, u.id);
		deleteSession(db, token);
		expect(validateSession(db, token)).toBeNull();
	});
});

describe('invites', () => {
	async function gm() {
		return createUser(db, {
			username: 'gm',
			displayName: 'GM',
			password: 'gm-password-1',
			role: 'gm'
		});
	}

	it('creates a player account once, with the invite role', async () => {
		const { token } = createInvite(db, (await gm()).id, 'player', 'for Will');
		const user = await redeemInvite(db, token, player);
		expect(user.role).toBe('player');
		expect(findOpenInvite(db, token)).toBeNull();
		await expect(redeemInvite(db, token, { ...player, username: 'other' })).rejects.toThrow(
			AuthError
		);
		expect(listInvites(db)[0]?.used_by_name).toBe('Will');
	});

	it('refuses an expired invite', async () => {
		const { token, expiresAt } = createInvite(db, (await gm()).id, 'player', '', 0);
		await expect(redeemInvite(db, token, player, expiresAt + 1)).rejects.toThrow('expired');
	});

	it('leaves the invite open when account creation fails', async () => {
		const { token } = createInvite(db, (await gm()).id, 'player', '');
		await expect(redeemInvite(db, token, { ...player, password: 'short' })).rejects.toThrow();
		expect(findOpenInvite(db, token)).not.toBeNull();
	});
});

describe('login throttle', () => {
	it('blocks after the limit within the window, then forgets', () => {
		const t = new Throttle(3, 1000);
		for (let i = 0; i < 3; i++) t.fail('k', 0);
		expect(t.blocked('k', 500)).toBe(true);
		expect(t.blocked('k', 1500)).toBe(false);
	});
});
