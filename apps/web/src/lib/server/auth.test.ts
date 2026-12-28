import { beforeEach, describe, expect, it } from 'vitest';
import { blankCharacter, createCharacter, getCharacter, listRemoved } from './characters.ts';
import { migrate, openDb, type Db } from './db.ts';
import { listVehicles, newVehicle, unremoveVehicle } from './vehicles.ts';
import {
	AuthError,
	SESSION_TTL,
	Throttle,
	bootstrapGm,
	cancelReset,
	checkPassword,
	closeInvite,
	createInvite,
	createReset,
	createSession,
	createUser,
	deleteSession,
	findOpenInvite,
	findOpenReset,
	hashToken,
	listInvites,
	listUsers,
	openResets,
	redeemInvite,
	redeemReset,
	removeUser,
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
		expect(listInvites(db)[0]).toMatchObject({ joined: ['Will'], open: false });
	});

	it('refuses an expired invite', async () => {
		const { token, expiresAt } = createInvite(db, (await gm()).id, 'player', '', { now: 0 });
		await expect(redeemInvite(db, token, player, expiresAt! + 1)).rejects.toThrow('expired');
	});

	it('leaves the invite open when account creation fails', async () => {
		const { token } = createInvite(db, (await gm()).id, 'player', '');
		await expect(redeemInvite(db, token, { ...player, password: 'short' })).rejects.toThrow();
		expect(findOpenInvite(db, token)).not.toBeNull();
	});

	it('gives a one-person link to only one of two at once', async () => {
		const { token } = createInvite(db, (await gm()).id, 'player', '');
		const tries = await Promise.allSettled([
			redeemInvite(db, token, player),
			redeemInvite(db, token, { ...player, username: 'pat' })
		]);
		expect(tries.map((t) => t.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(listUsers(db)).toHaveLength(2);
	});

	it('lets a whole group in with one link, each to an account of their own, until closed', async () => {
		const by = (await gm()).id;
		const { token, expiresAt } = createInvite(db, by, 'player', 'the table', {
			now: 0,
			many: true
		});
		expect(expiresAt).toBeNull();
		const a = await redeemInvite(db, token, player);
		await expect(redeemInvite(db, token, player)).rejects.toThrow('taken');
		const b = await redeemInvite(db, token, { ...player, username: 'pat', displayName: 'Pat' });
		expect([a.role, b.role]).toEqual(['player', 'player']);
		expect(a.id).not.toBe(b.id);
		const [invite] = listInvites(db);
		expect(invite).toMatchObject({ many: true, open: true, expiresAt: null });
		expect([...invite!.joined].sort()).toEqual(['Pat', 'Will']);
		closeInvite(db, invite!.id);
		await expect(redeemInvite(db, token, { ...player, username: 'late' })).rejects.toThrow(
			'no longer works'
		);
		expect(listInvites(db)[0]).toMatchObject({ open: false });
		expect(await checkPassword(db, 'pat', player.password)).toEqual(b);
	});

	it('never makes a GM with a link for a group, and forgets one nobody used', async () => {
		const by = (await gm()).id;
		expect(() => createInvite(db, by, 'gm', '', { many: true })).toThrow(AuthError);
		const { token } = createInvite(db, by, 'player', '', { many: true });
		closeInvite(db, listInvites(db)[0]!.id);
		expect(listInvites(db)).toEqual([]);
		expect(findOpenInvite(db, token)).toBeNull();
	});

	it('keeps invitations made before there were group links', async () => {
		const old = openDb(':memory:', 6);
		old.exec(`INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES
				('g', 'gm', 'GM', 'x', 'gm', 0), ('w', 'will', 'Will', 'x', 'player', 0);
			INSERT INTO invites (id, role, note, created_by, created_at, expires_at, used_by, used_at) VALUES
				('used', 'player', '', 'g', 2, 9, 'w', 5), ('open', 'player', '', 'g', 1, 9, NULL, NULL);`);
		migrate(old);
		expect(listInvites(old, 6)).toMatchObject([
			{ id: 'used', many: false, open: false, joined: ['Will'] },
			{ id: 'open', many: false, open: true, joined: [] }
		]);
		expect(listUsers(old)).toHaveLength(2);
	});
});

describe('password resets', () => {
	const fresh = 'another-long-one';
	const add = () => createUser(db, { ...player, role: 'player' });

	it('changes the password once, and signs the account out everywhere', async () => {
		const u = await add();
		const other = await createUser(db, { ...player, username: 'pat', role: 'player' });
		const old = createSession(db, u.id);
		const theirs = createSession(db, other.id);
		const { token, name } = createReset(db, u.id);
		expect(name).toBe('Will');
		// Nothing changes until the link is used.
		expect(await checkPassword(db, 'will', player.password)).not.toBeNull();
		expect(validateSession(db, old.token)).not.toBeNull();
		expect(await redeemReset(db, token, fresh)).toEqual(u);
		expect(await checkPassword(db, 'will', fresh)).toEqual(u);
		expect(await checkPassword(db, 'will', player.password)).toBeNull();
		expect(validateSession(db, old.token)).toBeNull();
		await expect(redeemReset(db, token, 'a-third-password')).rejects.toThrow('already been used');
		// And touches nobody else.
		expect(validateSession(db, theirs.token)).not.toBeNull();
		expect(await checkPassword(db, 'pat', player.password)).toEqual(other);
	});

	it('works for one link at a time, until it expires or is cancelled', async () => {
		const u = await add();
		const first = createReset(db, u.id, 0);
		const second = createReset(db, u.id, 0);
		expect(findOpenReset(db, first.token, 1)).toBeNull();
		expect(findOpenReset(db, second.token, 1)).toEqual(u);
		expect(openResets(db, 1)).toEqual({ [u.id]: second.expiresAt });
		await expect(redeemReset(db, second.token, fresh, second.expiresAt)).rejects.toThrow('expired');
		expect(openResets(db, second.expiresAt)).toEqual({});
		cancelReset(db, u.id);
		await expect(redeemReset(db, second.token, fresh, 1)).rejects.toThrow(AuthError);
		expect(await checkPassword(db, 'will', player.password)).toEqual(u);
	});

	it('is not used up by a password that is too short, and only one of two at once wins', async () => {
		const { token } = createReset(db, (await add()).id);
		await expect(redeemReset(db, token, 'short')).rejects.toThrow('at least 10');
		const tries = await Promise.allSettled([
			redeemReset(db, token, fresh),
			redeemReset(db, token, 'a-third-password')
		]);
		expect(tries.map((t) => t.status).sort()).toEqual(['fulfilled', 'rejected']);
	});

	it('stores only the hash of the link, and needs a real account', async () => {
		const { token } = createReset(db, (await add()).id);
		const row = db.prepare('SELECT id FROM password_resets').get() as { id: string };
		expect(row.id).toBe(hashToken(token));
		expect(findOpenReset(db, 'forged')).toBeNull();
		expect(() => createReset(db, 'nobody')).toThrow(AuthError);
	});
});

describe('removing an account', () => {
	const setUp = async (shelve = false) => {
		const boss = await createUser(db, { ...player, username: 'gm', role: 'gm' });
		const u = await createUser(db, { ...player, role: 'player' });
		const session = createSession(db, u.id);
		const reset = createReset(db, u.id);
		const pc = createCharacter(db, u, blankCharacter('Waylon Two'));
		expect(listUsers(db)[1]).toMatchObject({ id: u.id, characters: 1 });
		return { boss, u, session, reset, pc, name: removeUser(db, boss, u.id, { shelve }) };
	};

	it('signs them out for good and passes their characters to the GM', async () => {
		const { boss, u, session, reset, pc, name } = await setUp();
		expect(name).toBe('Will');
		expect(validateSession(db, session.token)).toBeNull();
		expect(await checkPassword(db, 'will', player.password)).toBeNull();
		expect(await checkPassword(db, `removed:${u.id}`, '')).toBeNull();
		await expect(redeemReset(db, reset.token, 'another-long-one')).rejects.toThrow(AuthError);
		expect(() => createReset(db, u.id)).toThrow(AuthError);
		// Even a session begun as the account was being removed is no use.
		expect(validateSession(db, createSession(db, u.id).token)).toBeNull();
		expect(getCharacter(db, boss, pc)).toMatchObject({ ownerId: boss.id });
		expect(listUsers(db)).toHaveLength(1);
		// Nothing can be given to them any more.
		expect(() => createCharacter(db, boss, blankCharacter('X'), { ownerId: u.id })).toThrow(
			'No such account'
		);
	});

	it('can take the characters off the roster, from where the GM can bring them back', async () => {
		const { boss, pc } = await setUp(true);
		expect(() => getCharacter(db, boss, pc)).toThrow();
		expect(listRemoved(db, boss).map((c) => c.id)).toEqual([pc]);
	});

	it('frees the username, and the new account has nothing of the old', async () => {
		const { u } = await setUp();
		const again = await createUser(db, { ...player, role: 'player' });
		expect(again.id).not.toBe(u.id);
		expect(listUsers(db).find((x) => x.id === again.id)).toMatchObject({ characters: 0 });
	});

	it.each([false, true])(
		'passes their vehicles to the GM too (off the list: %s)',
		async (shelve) => {
			const boss = await createUser(db, { ...player, username: 'boss', role: 'gm' });
			const u = await createUser(db, { ...player, role: 'player' });
			const id = newVehicle(db, u, { name: 'Truck', size: 5, locomotion: 'wheeled' });
			expect(listUsers(db)[1]).toMatchObject({ vehicles: 1, characters: 0 });
			removeUser(db, boss, u.id, { shelve });
			expect(listVehicles(db, boss).map((v) => v.id)).toEqual(shelve ? [] : [id]);
			if (shelve) unremoveVehicle(db, boss, id);
			expect(listVehicles(db, boss)[0]).toMatchObject({ id, ownerId: boss.id });
		}
	);

	it('is for a GM, never themself, and only once', async () => {
		const { boss, u } = await setUp();
		const pat = await createUser(db, { ...player, username: 'pat', role: 'player' });
		expect(() => removeUser(db, pat, boss.id)).toThrow('Only a GM');
		expect(() => removeUser(db, boss, boss.id)).toThrow('your own');
		expect(() => removeUser(db, boss, u.id)).toThrow('No such account');
		// The history of who joined remains.
		const { token } = createInvite(db, boss.id, 'player', '', { many: true });
		const c = await redeemInvite(db, token, { ...player, username: 'cat', displayName: 'Cat' });
		removeUser(db, boss, c.id);
		expect(listInvites(db)[0]!.joined).toEqual(['Cat (removed)']);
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
