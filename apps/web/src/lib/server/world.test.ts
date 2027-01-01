import { describe, expect, it } from 'vitest';
import { treeOf } from '../world.ts';
import type { SessionUser } from './auth.ts';
import { bestiaryEntry } from './bestiary.ts';
import {
	blankCharacter,
	CharacterError,
	createCharacter,
	removeCharacter,
	setVisibility
} from './characters.ts';
import { migrate, openDb, type Db } from './db.ts';
import { getFight } from './fights.ts';
import { getGroup } from './groups.ts';
import { planImport, runImport, type Standing } from './world-import.ts';
import {
	addLink,
	ANY_PLAYER,
	branchOf,
	createEntry,
	entriesOf,
	fightFrom,
	getEntry,
	groupFrom,
	listLinks,
	listPeople,
	listWorld,
	removeEntry,
	removeLink,
	saveEntry,
	seenEntry,
	seenWorld,
	setPerson,
	shareEntries,
	shareEntry,
	shareLink,
	sharePerson,
	unremoveEntry,
	type EntryInput
} from './world.ts';

const user = (id: string, role: 'gm' | 'player'): SessionUser => ({
	id,
	username: id,
	displayName: id,
	role
});
const gm = user('gm', 'gm');
const will = user('will', 'player');
const mike = user('mike', 'player');

function open(upTo?: number): Db {
	const db = openDb(':memory:', upTo);
	const add = db.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will, mike]) add.run(u.id, u.username, u.displayName, u.role);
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
const place = (db: Db, name: string, more: Partial<EntryInput> = {}) =>
	createEntry(db, gm, { kind: 'place', name, ...more });

describe('places and organizations', () => {
	it('are for the GM alone to read whole and to change', () => {
		const db = open();
		const id = place(db, 'Mill');
		const other = place(db, 'Ford');
		const pc = createCharacter(db, will, blankCharacter('Ash'));
		const tries = [
			() => listWorld(db, will),
			() => getEntry(db, will, id),
			() => listLinks(db, will, id),
			() => listPeople(db, will, id),
			() => createEntry(db, will, { kind: 'place', name: 'Mine' }),
			() => saveEntry(db, will, id, 1, { kind: 'place', name: 'Mine' }),
			() => shareEntry(db, will, id, true),
			() => shareEntries(db, will, [{ id, on: true }]),
			() => branchOf(db, will, id),
			() => removeEntry(db, will, id),
			() => unremoveEntry(db, will, id),
			() => addLink(db, will, id, other, 'trade'),
			() => shareLink(db, will, id, other, 'trade', true),
			() => removeLink(db, will, id, other, 'trade'),
			() => setPerson(db, will, id, pc, 1),
			() => sharePerson(db, will, id, pc, true),
			() => groupFrom(db, will, id, []),
			() => fightFrom(db, will, id, []),
			() => planImport(db, will, '{}'),
			() => runImport(db, will, '{}', [])
		];
		expect(tries.map(status)).toEqual(tries.map(() => 403));
	});

	it('refuse a save over newer words, and a place inside itself', () => {
		const db = open();
		const a = place(db, 'Valley');
		const b = place(db, 'Town', { parentId: a });
		const c = place(db, 'Inn', { parentId: b });
		saveEntry(db, gm, a, 1, { kind: 'place', name: 'Green Valley' });
		expect(status(() => saveEntry(db, gm, a, 1, { kind: 'place', name: 'Old' }))).toBe(409);
		expect(getEntry(db, gm, a)).toMatchObject({ name: 'Green Valley', revision: 2 });
		for (const parentId of [a, b, c])
			expect(status(() => saveEntry(db, gm, a, 2, { kind: 'place', name: 'V', parentId }))).toBe(
				400
			);
		const org = createEntry(db, gm, { kind: 'organization', name: 'Guild' });
		expect(status(() => place(db, 'Hall', { parentId: org }))).toBe(400);
		expect(status(() => place(db, '  '))).toBe(400);
	});

	it('stand at the top while what they lie in is removed, and go back with it', () => {
		const db = open();
		const town = place(db, 'Town');
		const inn = place(db, 'Inn', { parentId: town });
		shareEntry(db, gm, town, true);
		removeEntry(db, gm, town);
		expect(treeOf(listWorld(db, gm)).map((b) => b.entry.id)).toEqual([inn]);
		expect(status(() => getEntry(db, gm, town))).toBe(404);
		unremoveEntry(db, gm, town);
		expect(treeOf(listWorld(db, gm))[0]).toMatchObject({
			entry: { id: town, shared: false },
			children: [{ entry: { id: inn } }]
		});
	});

	it('are linked once, whichever end a mutual link is made from', () => {
		const db = open();
		const a = place(db, 'A');
		const b = place(db, 'B');
		addLink(db, gm, a, b, 'trade');
		expect(status(() => addLink(db, gm, b, a, 'trade'))).toBe(400);
		addLink(db, gm, a, b, 'controls');
		addLink(db, gm, b, a, 'controls');
		expect(listLinks(db, gm, b).map((l) => l.words)).toEqual([
			'Controlled by',
			'Controls',
			'Trades with'
		]);
		expect(status(() => addLink(db, gm, a, a, 'trade'))).toBe(400);
		expect(status(() => addLink(db, gm, a, b, 'toString'))).toBe(400);
	});
});

describe('what players see', () => {
	/** Everything not shared carries the word SECRET, in every place words can be. */
	function world() {
		const db = open();
		const hidden = place(db, 'SECRET vault');
		const town = place(db, 'Town', {
			type: 'Freehold',
			parentId: hidden,
			description: 'A town on a hill.',
			gmNotes: 'SECRET notes',
			facts: [
				{ label: 'People', value: '650', shared: true },
				{ label: 'SECRET stores', value: 'SECRET 110', shared: false }
			]
		});
		const cellar = place(db, 'SECRET cellar', { parentId: town });
		const cult = createEntry(db, gm, { kind: 'organization', name: 'SECRET cult' });
		const guild = createEntry(db, gm, { kind: 'organization', name: 'Guild' });
		const mill = place(db, 'Mill', { parentId: town });
		for (const id of [town, guild, mill]) shareEntry(db, gm, id, true);
		addLink(db, gm, cult, town, 'controls', 'SECRET note');
		shareLink(db, gm, cult, town, 'controls', true);
		addLink(db, gm, guild, town, 'based-in', 'SECRET note');
		shareLink(db, gm, guild, town, 'based-in', true);
		addLink(db, gm, guild, town, 'enemy', 'SECRET note');

		const npc = (name: string) =>
			createCharacter(db, gm, { ...bestiaryEntry('covenant-regular')!.doc, name });
		const smith = npc('Smith');
		const spy = npc('SECRET spy');
		const gone = npc('SECRET dead man');
		const ash = createCharacter(db, will, blankCharacter('SECRET Ash'));
		setPerson(db, gm, town, smith, 1, 'The smith');
		setPerson(db, gm, town, spy, 12, 'SECRET agent');
		setPerson(db, gm, town, gone, 1, 'SECRET');
		setPerson(db, gm, town, ash, 1, 'Scout');
		for (const id of [smith, gone, ash]) sharePerson(db, gm, town, id, true);
		removeCharacter(db, gm, gone);
		return { db, hidden, town, cellar, cult, guild, mill, smith, spy, ash };
	}

	it('is only what has been shared, piece by piece', () => {
		const { db, hidden, town, cellar, cult, guild, mill } = world();
		const seen = [seenWorld(db), ...[town, guild, mill].map((id) => seenEntry(db, mike, id))];
		expect(JSON.stringify(seen)).not.toContain('SECRET');
		for (const id of [hidden, cellar, cult]) {
			expect(JSON.stringify(seen)).not.toContain(id);
			expect(status(() => seenEntry(db, mike, id))).toBe(404);
		}
		expect(seenEntry(db, mike, town)).toEqual({
			id: town,
			kind: 'place',
			type: 'Freehold',
			name: 'Town',
			description: 'A town on a hill.',
			facts: [{ label: 'People', value: '650' }],
			within: [{ id: mill, name: 'Mill' }],
			links: [{ words: 'Home of', id: guild, name: 'Guild' }],
			people: [{ name: 'Smith', role: 'The smith', count: 1 }]
		});
		expect(seenEntry(db, mike, mill)).toMatchObject({ parent: { id: town, name: 'Town' } });
		expect(seenEntry(db, ANY_PLAYER, town)).toEqual(seenEntry(db, mike, town));
	});

	it("names a player's own character only while it is shared, and links only sheets they may open", () => {
		const { db, town, ash, smith } = world();
		const names = (u: SessionUser) =>
			seenEntry(db, u, town).people.map((p) => [p.name, p.sheet !== undefined]);
		expect(names(will)).toEqual([
			['SECRET Ash', true],
			['Smith', false]
		]);
		expect(names(mike)).toEqual([['Smith', false]]);
		setVisibility(db, will, ash, 'party');
		setVisibility(db, gm, smith, 'party');
		expect(names(mike)).toEqual([
			['SECRET Ash', true],
			['Smith', true]
		]);
		setVisibility(db, will, ash, 'owner');
		expect(names(mike)).toEqual([['Smith', true]]);
	});

	it('on a character is only the shared entries it is shared in', () => {
		const { db, town, cult, ash, spy } = world();
		setPerson(db, gm, cult, ash, 1, 'SECRET');
		sharePerson(db, gm, cult, ash, true);
		expect(entriesOf(db, will, ash)).toEqual([{ id: town, name: 'Town', role: 'Scout' }]);
		expect(entriesOf(db, gm, ash)).toHaveLength(2);
		expect(entriesOf(db, will, spy)).toEqual([]);
		shareEntry(db, gm, town, false);
		expect(entriesOf(db, will, ash)).toEqual([]);
		expect(status(() => seenEntry(db, will, town))).toBe(404);
	});
});

describe('sharing several at once', () => {
	it('takes all that lies in an entry, and nothing beside it', () => {
		const db = open();
		const hill = place(db, 'Hill');
		const town = place(db, 'Town', { parentId: hill });
		const inn = place(db, 'Inn', { parentId: town });
		const gone = place(db, 'Gone', { parentId: town });
		const far = place(db, 'Far');
		removeEntry(db, gm, gone);
		expect(branchOf(db, gm, hill).map((e) => e.id)).toEqual([hill, town, inn]);
		expect(branchOf(db, gm, inn).map((e) => e.id)).toEqual([inn]);
		expect(status(() => branchOf(db, gm, gone))).toBe(404);
		expect(branchOf(db, gm, far)).toHaveLength(1);
	});

	it('shares and hides those named, and leaves all else about them as it was', () => {
		const db = open();
		const hill = place(db, 'Hill', {
			description: 'A hill.',
			gmNotes: 'SECRET note',
			facts: [{ label: 'SECRET figure', value: '1', shared: false }]
		});
		const town = place(db, 'Town', { parentId: hill });
		const vault = place(db, 'SECRET vault', { parentId: hill });
		const gone = place(db, 'SECRET ruin', { parentId: hill });
		addLink(db, gm, hill, town, 'trade', 'SECRET link');
		shareEntry(db, gm, town, true);
		removeEntry(db, gm, gone);
		const revision = getEntry(db, gm, hill).revision;
		shareEntries(db, gm, [
			{ id: hill, on: true },
			{ id: town, on: false },
			{ id: gone, on: true }
		]);
		expect(seenWorld(db).map((e) => e.id)).toEqual([hill]);
		shareEntries(db, gm, [{ id: town, on: true }]);
		const seen = seenEntry(db, will, hill);
		expect(seen.within).toEqual([{ id: town, name: 'Town' }]);
		expect(JSON.stringify([seen, seenWorld(db)])).not.toContain('SECRET');
		// A page open elsewhere can still be saved, and what was removed comes back unshared.
		expect(getEntry(db, gm, hill).revision).toBe(revision);
		unremoveEntry(db, gm, gone);
		expect([gone, vault].map((id) => getEntry(db, gm, id).shared)).toEqual([false, false]);
	});
});

describe('a group or a fight from an entry', () => {
	it('takes those ticked, with their numbers', () => {
		const db = open();
		const band = createEntry(db, gm, { kind: 'organization', name: 'River band' });
		const raider = createCharacter(db, gm, bestiaryEntry('covenant-regular')!.doc);
		const chief = createCharacter(db, gm, bestiaryEntry('covenant-sergeant')!.doc);
		const ash = createCharacter(db, will, blankCharacter('Ash'));
		setPerson(db, gm, band, raider, 200);
		setPerson(db, gm, band, chief, 1);
		setPerson(db, gm, band, ash, 1);
		const group = groupFrom(db, gm, band, [{ characterId: raider, count: 200 }]);
		expect(getGroup(db, gm, group)).toMatchObject({
			name: 'River band',
			members: [{ characterId: raider, count: 200 }]
		});
		// More than a fight can hold is refused, and leaves no fight behind.
		expect(status(() => fightFrom(db, gm, band, [{ characterId: raider, count: 200 }]))).toBe(400);
		expect(db.prepare('SELECT COUNT(*) AS n FROM fights').get()).toMatchObject({ n: 0 });
		const fight = fightFrom(db, gm, band, [
			{ characterId: raider, count: 4 },
			{ characterId: ash, count: 1 }
		]);
		const sides = getFight(db, gm, fight).fight.combatants.map((c) => c.side);
		expect(sides.filter((s) => s === 'foes')).toHaveLength(4);
		expect(sides.filter((s) => s === 'heroes')).toHaveLength(1);
		expect(status(() => groupFrom(db, gm, band, []))).toBe(400);
		expect(status(() => groupFrom(db, gm, band, [{ characterId: 'nobody', count: 1 }]))).toBe(400);
	});
});

describe('taking in a file', () => {
	const e = (key: string, more: object = {}) => ({ key, kind: 'place', name: key, ...more });
	const file = (...entries: object[]) =>
		JSON.stringify({ format: 'apocalypto-world', version: 1, source: 'Test', entries });
	const standings = (db: Db, json: string): Record<string, Standing> =>
		Object.fromEntries(planImport(db, gm, json).items.map((i) => [i.key, i.standing]));
	const taken = (db: Db, json: string) =>
		planImport(db, gm, json)
			.items.filter((i) => i.take)
			.map((i) => i.key);
	const byKey = (db: Db, key: string) => listWorld(db, gm).find((x) => x.key === key)!;

	const first = file(
		e('inn', { parent: 'town', description: 'Warm.' }),
		e('town', {
			facts: [{ label: 'People', value: '500' }],
			links: [{ to: 'guild', kind: 'trade' }]
		}),
		e('guild', { kind: 'organization' })
	);

	it('brings everything in for the GM only, and then has nothing more to do', () => {
		const db = open();
		expect(standings(db, first)).toEqual({ inn: 'new', town: 'new', guild: 'new' });
		expect(listWorld(db, gm)).toEqual([]);
		runImport(db, gm, first, ['inn', 'town', 'guild']);
		expect(byKey(db, 'inn').parentId).toBe(byKey(db, 'town').id);
		expect(listLinks(db, gm, byKey(db, 'guild').id)).toMatchObject([
			{ words: 'Trades with', shared: false }
		]);
		expect(seenWorld(db)).toEqual([]);
		expect(standings(db, first)).toEqual({ inn: 'same', town: 'same', guild: 'same' });
	});

	it("never takes the file's words over the GM's unless ticked", () => {
		const db = open();
		runImport(db, gm, first, ['inn', 'town', 'guild']);
		const inn = byKey(db, 'inn');
		saveEntry(db, gm, inn.id, inn.revision, { ...inn, description: 'Cold.' });
		removeEntry(db, gm, byKey(db, 'guild').id);
		const newer = file(
			e('inn', { parent: 'town', description: 'Warm and dry.' }),
			e('town', { facts: [{ label: 'People', value: '650' }] }),
			e('guild', { kind: 'organization' })
		);
		expect(planImport(db, gm, newer).items).toMatchObject([
			{ key: 'inn', standing: 'edited', parts: ['description'], take: false },
			{ key: 'town', standing: 'changed', parts: ['figures', 'links'], take: true },
			{ key: 'guild', standing: 'removed', take: false }
		]);
		// An edit counts even when the file has not changed.
		expect(standings(db, first).inn).toBe('edited');
		runImport(db, gm, newer, taken(db, newer));
		expect(byKey(db, 'inn').description).toBe('Cold.');
		expect(byKey(db, 'town').facts).toEqual([{ label: 'People', value: '650', shared: false }]);
		runImport(db, gm, newer, ['inn']);
		expect(byKey(db, 'inn').description).toBe('Warm and dry.');
	});

	it('leaves alone what is shared and what is not, and a link the GM took off', () => {
		const db = open();
		runImport(db, gm, first, ['inn', 'town', 'guild']);
		const town = byKey(db, 'town');
		saveEntry(db, gm, town.id, town.revision, {
			...town,
			facts: [{ label: 'People', value: '500', shared: true }]
		});
		shareEntry(db, gm, town.id, true);
		removeLink(db, gm, town.id, byKey(db, 'guild').id, 'trade');
		const newer = file(
			e('town', {
				facts: [
					{ label: 'People', value: '650' },
					{ label: 'Stores', value: '110' }
				],
				links: [{ to: 'guild', kind: 'trade' }]
			}),
			e('guild', { kind: 'organization' })
		);
		expect(planImport(db, gm, newer).items[0]).toMatchObject({ standing: 'changed', shared: true });
		runImport(db, gm, newer, ['town']);
		expect(byKey(db, 'town')).toMatchObject({
			shared: true,
			facts: [
				{ label: 'People', shared: true },
				{ label: 'Stores', shared: false }
			]
		});
		expect(listLinks(db, gm, town.id)).toEqual([]);
	});

	it('finishes parents and links when what they wait for comes in later', () => {
		const db = open();
		runImport(db, gm, first, ['inn']);
		expect(byKey(db, 'inn').parentId).toBeUndefined();
		runImport(db, gm, first, ['town']);
		expect(standings(db, first)).toEqual({ inn: 'changed', town: 'changed', guild: 'new' });
		runImport(db, gm, first, taken(db, first));
		expect(standings(db, first)).toEqual({ inn: 'same', town: 'same', guild: 'same' });
		expect(byKey(db, 'inn').parentId).toBe(byKey(db, 'town').id);
	});

	it('warns of an entry made by hand under the same name', () => {
		const db = open();
		place(db, 'Town');
		expect(planImport(db, gm, first).items[1]).toMatchObject({
			standing: 'new',
			namesake: true,
			take: false
		});
	});

	it('refuses a file that does not hold together, and changes nothing then', () => {
		const db = open();
		const bad = [
			'not json',
			'{}',
			file(e('a'), e('a')),
			file(e('a', { parent: 'b' })),
			file(e('a', { parent: 'b' }), e('b', { kind: 'organization' })),
			file(e('a', { links: [{ to: 'b', kind: 'trade' }] })),
			file(e('a', { shared: true }))
		];
		for (const json of bad) expect(status(() => planImport(db, gm, json))).toBe(400);
		const loop = file(e('a', { parent: 'b' }), e('b', { parent: 'a' }));
		expect(status(() => runImport(db, gm, loop, ['a', 'b']))).toBe(400);
		expect(listWorld(db, gm)).toEqual([]);
	});
});

describe('migration 14', () => {
	it('leaves an older database as it was', () => {
		const db = open(13);
		createCharacter(db, will, blankCharacter('Ash'));
		createCharacter(db, gm, bestiaryEntry('covenant-regular')!.doc);
		const old = () =>
			JSON.stringify(
				['characters', 'character_versions', 'users', 'maps', 'settings'].map((t) =>
					db.prepare(`SELECT * FROM ${t}`).all()
				)
			);
		const before = old();
		migrate(db);
		expect(old()).toBe(before);
		expect(listWorld(db, gm)).toEqual([]);
	});
});
