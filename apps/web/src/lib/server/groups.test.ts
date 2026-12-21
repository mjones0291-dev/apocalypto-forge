import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import { bestiary, bestiaryEntry } from './bestiary.ts';
import {
	blankCharacter,
	CharacterError,
	createCharacter,
	getCharacter,
	removeCharacter,
	unremoveCharacter
} from './characters.ts';
import { openDb, schemaVersion, type Db } from './db.ts';
import {
	createGroup,
	deleteGroup,
	getGroup,
	listGroups,
	setMember,
	updateGroup
} from './groups.ts';
import { rulesetFor } from './ruleset.ts';

const user = (id: string, role: 'gm' | 'player'): SessionUser => ({
	id,
	username: id,
	displayName: id,
	role
});
const gm = user('gm', 'gm');
const will = user('will', 'player');

function withUsers(db: Db): Db {
	const add = db.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will]) add.run(u.id, u.username, u.displayName, u.role);
	return db;
}
const status = (work: () => unknown): number | undefined => {
	try {
		work();
	} catch (err) {
		if (err instanceof CharacterError) return err.status;
		throw err;
	}
	return undefined;
};

describe('groups', () => {
	it('gather NPCs and monsters, with how many of each', () => {
		const db = withUsers(openDb(':memory:'));
		const regular = createCharacter(db, gm, bestiaryEntry('covenant-regular')!.doc);
		const sergeant = createCharacter(db, gm, bestiaryEntry('covenant-sergeant')!.doc);
		const id = createGroup(db, gm, ' Covenant squad ');
		setMember(db, gm, id, regular, 8);
		setMember(db, gm, id, sergeant, 1);
		setMember(db, gm, id, regular, 6);
		expect(getGroup(db, gm, id)).toMatchObject({
			name: 'Covenant squad',
			members: [
				{ characterId: regular, count: 6 },
				{ characterId: sergeant, count: 1 }
			]
		});
		// Off the roster is out of the group, until it is brought back.
		removeCharacter(db, gm, sergeant);
		expect(getGroup(db, gm, id).members).toHaveLength(1);
		unremoveCharacter(db, gm, sergeant);
		expect(getGroup(db, gm, id).members).toHaveLength(2);
		setMember(db, gm, id, sergeant, 0);
		expect(getGroup(db, gm, id).members).toHaveLength(1);

		updateGroup(db, gm, id, { name: 'Squad', notes: 'On the river road.' });
		expect(getGroup(db, gm, id)).toMatchObject({ name: 'Squad', notes: 'On the river road.' });
		deleteGroup(db, gm, id);
		expect(listGroups(db, gm)).toEqual([]);
		expect(getCharacter(db, gm, regular).doc.name).toBe('Covenant regular');
	});

	it('refuse bad numbers, player characters and players', () => {
		const db = withUsers(openDb(':memory:'));
		const id = createGroup(db, gm, 'Encounter');
		const wolf = createCharacter(db, gm, bestiaryEntry('wolf')!.doc);
		const pc = createCharacter(db, gm, blankCharacter('Pat'));
		for (const n of [-1, 1.5, 1000, NaN])
			expect(status(() => setMember(db, gm, id, wolf, n))).toBe(400);
		expect(status(() => setMember(db, gm, id, pc, 1))).toBe(400);
		expect(status(() => setMember(db, gm, 'nope', wolf, 1))).toBe(404);
		expect(status(() => setMember(db, gm, id, 'nope', 1))).toBe(404);
		expect(status(() => createGroup(db, gm, '  '))).toBe(400);
		for (const work of [
			() => listGroups(db, will),
			() => createGroup(db, will, 'Mine'),
			() => setMember(db, will, id, wolf, 1),
			() => updateGroup(db, will, id, { name: 'x', notes: '' }),
			() => deleteGroup(db, will, id)
		])
			expect(status(work)).toBe(403);
	});

	it('are added to a database that already has characters', () => {
		const dir = mkdtempSync(path.join(tmpdir(), 'forge-migrate-'));
		const file = path.join(dir, 'forge.db');
		try {
			// The live database before this change: schema 3, with rows in it.
			const old = withUsers(openDb(file, 3));
			const id = createCharacter(old, gm, blankCharacter('Pat'));
			expect(old.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 3 });
			old.close();

			const db = openDb(file);
			expect(db.prepare('PRAGMA user_version').get()).toMatchObject({
				user_version: schemaVersion
			});
			expect(getCharacter(db, gm, id).doc.name).toBe('Pat');
			const wolf = createCharacter(db, gm, bestiaryEntry('wolf')!.doc);
			setMember(db, gm, createGroup(db, gm, 'New'), wolf, 3);
			expect(listGroups(db, gm)[0]!.members).toHaveLength(1);
			db.close();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe('the bestiary', () => {
	it('is bundled, in order, and says where the source differs', () => {
		expect(bestiary.length).toBeGreaterThan(50);
		expect(bestiary[0]).toMatchObject({ id: 'zombie', group: 'The dead' });
		expect(bestiaryEntry('sidhe-warrior')!.differs).toEqual([
			'Section 24 prints running die d10; the rules give the figure here.'
		]);
		expect(bestiaryEntry('werewolf-covenant')!.differs).toEqual([]);
	});

	it("leaves no trace in the ruleset a player's browser gets", () => {
		const sent = JSON.stringify(rulesetFor('player'));
		expect(rulesetFor('player').items.some((i) => i.kind === 'ability')).toBe(false);
		for (const word of ['Einsatzgruppe', 'Icehole', 'black-magic', 'Unearthly Beauty'])
			expect(sent).not.toContain(word);
	});
});
