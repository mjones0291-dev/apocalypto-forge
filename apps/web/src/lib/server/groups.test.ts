import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CharacterDoc, evaluate } from '@sw-char/engine';
import { describe, expect, it, vi } from 'vitest';
import type { SessionUser } from './auth.ts';
import { bestiary, bestiaryEntry } from './bestiary.ts';
import {
	approveCharacter,
	blankCharacter,
	CharacterError,
	createCharacter,
	getCharacter,
	grantAdvance,
	removeCharacter,
	restoreVersion,
	saveCharacter,
	setVisibility,
	submitCharacter,
	unremoveCharacter
} from './characters.ts';
import { migrate, openDb, schemaVersion, type Db } from './db.ts';
import {
	createGroup,
	deleteGroup,
	getGroup,
	listGroups,
	setMember,
	shareParty,
	updateGroup
} from './groups.ts';
import { REBUILT, REBUILT_HEALER } from './rebuilt-veterans.data.ts';
import { rebuildVeteran } from './rebuilt-veterans.ts';
import { rules, rulesetFor } from './ruleset.ts';
import { section16 } from './section-16.test-data.ts';
import { correctSpecializations } from './specializations.ts';
import { veteran } from './veterans.ts';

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

	it('gather the party, one of each player character', () => {
		const db = withUsers(openDb(':memory:'));
		const id = createGroup(db, gm, 'The party');
		const wolf = createCharacter(db, gm, veteran('don-wulf')!.doc);
		// A player's own, unfinished and not shared.
		const pat = createCharacter(db, will, blankCharacter('Pat'));
		setMember(db, gm, id, wolf, 1);
		setMember(db, gm, id, pat, 1);
		setMember(db, gm, id, pat, 1);
		expect(getGroup(db, gm, id).members).toEqual([
			{ characterId: wolf, count: 1 },
			{ characterId: pat, count: 1 }
		]);
		expect(status(() => setMember(db, gm, id, pat, 2))).toBe(400);
		setMember(db, gm, id, pat, 0);
		expect(getGroup(db, gm, id).members).toHaveLength(1);
	});

	it('share the party with every player at once, and nobody else', () => {
		const db = withUsers(openDb(':memory:'));
		const jim = user('jim', 'player');
		db.prepare(
			"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES ('jim', 'jim', 'jim', 'x', 'player', 0)"
		).run();
		const id = createGroup(db, gm, 'The party');
		const wolf = createCharacter(db, gm, veteran('don-wulf')!.doc);
		const pat = createCharacter(db, will, blankCharacter('Pat'));
		const out = createCharacter(db, will, blankCharacter('Not in it'));
		const regular = createCharacter(db, gm, bestiaryEntry('covenant-regular')!.doc);
		for (const c of [wolf, pat, regular]) setMember(db, gm, id, c, 1);
		const seen = () =>
			[wolf, pat, out, regular].map((c) => !status(() => getCharacter(db, jim, c)));

		expect(seen()).toEqual([false, false, false, false]);
		shareParty(db, gm, id, true);
		expect(seen()).toEqual([true, true, false, false]);
		// Its own player can still take it back, and the GM all of them.
		setVisibility(db, will, pat, 'owner');
		expect(seen()).toEqual([true, false, false, false]);
		shareParty(db, gm, id, true);
		setVisibility(db, gm, regular, 'party');
		shareParty(db, gm, id, false);
		expect(seen()).toEqual([false, false, false, true]);
	});

	it('refuse bad numbers and players', () => {
		const db = withUsers(openDb(':memory:'));
		const id = createGroup(db, gm, 'Encounter');
		const wolf = createCharacter(db, gm, bestiaryEntry('wolf')!.doc);
		for (const n of [-1, 1.5, 1000, NaN])
			expect(status(() => setMember(db, gm, id, wolf, n))).toBe(400);
		expect(status(() => setMember(db, gm, 'nope', wolf, 1))).toBe(404);
		expect(status(() => setMember(db, gm, id, 'nope', 1))).toBe(404);
		expect(status(() => createGroup(db, gm, '  '))).toBe(400);
		for (const work of [
			() => listGroups(db, will),
			() => createGroup(db, will, 'Mine'),
			() => setMember(db, will, id, wolf, 1),
			() => updateGroup(db, will, id, { name: 'x', notes: '' }),
			() => shareParty(db, will, id, true),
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

describe('veterans saved with free specializations', () => {
	/** Don Wulf as he was issued: Section 16's lists at creation, and Battle for Advance 16. */
	function asIssued(): CharacterDoc {
		const doc = structuredClone(section16('don-wulf'));
		if (doc.build.mode !== 'ledger') throw new Error('not a ledger');
		const skill = (id: string) => ledgerSkills(doc).find((s) => s.id === id)!;
		skill('fighting').specializations = ['Unarmed', 'Short Blade'];
		skill('shooting').specializations = [
			'Long Gun, Self-loading',
			'Pistol, Self-loading',
			'Support Weapons'
		];
		doc.build.advances[15] = { skills: ['battle'] };
		return doc;
	}
	const ledgerSkills = (d: CharacterDoc) =>
		d.build.mode === 'ledger' ? d.build.creation.skills : [];

	it('are corrected once, keeping the choices made since', () => {
		const dir = mkdtempSync(path.join(tmpdir(), 'forge-migrate-'));
		const file = path.join(dir, 'forge.db');
		try {
			const old = withUsers(openDb(file, 4));
			const doc = asIssued();
			const id = createCharacter(old, gm, doc, { ownerId: will.id, veteran: 'don-wulf' });
			const later = structuredClone(doc);
			if (later.build.mode === 'ledger')
				later.build.advances.push({ edge: 'bruiser' }, { edge: 'sidekick' } as never);
			saveCharacter(old, gm, id, 1, later);
			// One the GM had already changed is left alone, and the rules check speaks up.
			const own = asIssued();
			ledgerSkills(own).find((s) => s.id === 'fighting')!.specializations = ['Pole Arm', 'Unarmed'];
			const changed = createCharacter(old, gm, own, { veteran: 'don-wulf' });
			// Stored as the live site has it, with the option that is gone.
			old.exec(
				`UPDATE character_versions SET document = json_set(document, '$.options', json('{"veteranSpecializations":true}'))`
			);
			const plain = createCharacter(old, gm, blankCharacter('Pat'));
			old.close();

			const db = openDb(file);
			const c = getCharacter(db, will, id);
			expect(c.version).toBe(3);
			expect(c.settledVersion).toBe(3);
			expect(evaluate(c.doc, rules).issues.filter((i) => i.severity === 'error')).toEqual([]);
			const want = structuredClone(section16('don-wulf').build);
			if (want.mode === 'ledger' && c.doc.build.mode === 'ledger') {
				expect(c.doc.build.creation).toEqual(want.creation);
				expect(c.doc.build.advances.slice(0, 16)).toEqual(want.advances);
				expect(c.doc.build.advances.slice(16)).toMatchObject([
					{ edge: 'bruiser' },
					{ edge: 'sidekick' }
				]);
			}
			// His player can go on saving, and the older versions still open.
			const { doc: mine } = saveCharacter(db, will, id, 3, { ...c.doc, concept: 'Sheriff' });
			expect(mine.concept).toBe('Sheriff');
			expect(restoreVersion(db, gm, id, 1).version).toBe(5);

			expect(getCharacter(db, gm, changed).version).toBe(1);
			expect(evaluate(getCharacter(db, gm, changed).doc, rules).ok).toBe(false);
			expect(getCharacter(db, gm, plain).version).toBe(1);
			db.close();
			const again = openDb(file);
			expect(getCharacter(again, gm, id).version).toBe(5);
			again.close();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it('come out as the veterans were next offered, all five of them', () => {
		const issued: Record<string, [Record<string, string[]>, number, string[]]> = {
			'anathema-vice': [
				{
					fighting: ['Unarmed', 'Short Blade'],
					shooting: ['Long Gun, Manual', 'Pistol, Self-loading', 'Long Gun, Self-loading']
				},
				15,
				['language', 'repair']
			],
			'don-wulf': [
				{
					fighting: ['Unarmed', 'Short Blade'],
					shooting: ['Long Gun, Self-loading', 'Pistol, Self-loading', 'Support Weapons']
				},
				15,
				['battle']
			],
			'sven-gheit-martel': [
				{
					fighting: ['Long Blade', 'Unarmed'],
					shooting: ['Long Gun, Self-loading', 'Pistol, Self-loading', 'Support Weapons']
				},
				15,
				['survival', 'thievery']
			],
			'waylon-hamrick': [
				{
					piloting: ['Rotary', 'Drones'],
					repair: ['Engines', 'Weapons'],
					shooting: ['Long Gun, Self-loading', 'Pistol, Self-loading', 'Support Weapons']
				},
				15,
				['repair']
			],
			'lars-jorgenson': [
				{ shooting: ['Long Gun, Self-loading', 'Long Gun, Manual', 'Pistol, Self-loading'] },
				17,
				['athletics']
			]
		};
		for (const [id, [specs, at, raised]] of Object.entries(issued)) {
			const now = section16(id);
			const was = structuredClone(now);
			for (const [s, list] of Object.entries(specs))
				ledgerSkills(was).find((x) => x.id === s)!.specializations = list;
			if (was.build.mode === 'ledger') was.build.advances[at] = { skills: raised };
			expect(correctSpecializations(id, was), id).toEqual(now);
			// Done once, it does not match again.
			expect(correctSpecializations(id, now), id).toBeUndefined();
		}
	});
});

describe('veterans saved with their Advances set', () => {
	it('are opened to their players, but for what the GM has settled since', () => {
		const old = withUsers(openDb(':memory:', 8));
		const issued = (set = 16, target = 18): CharacterDoc => ({
			...structuredClone(section16('don-wulf')),
			setAdvances: set,
			targetAdvances: target
		});
		const opts = { ownerId: will.id, veteran: 'don-wulf' };
		const a = createCharacter(old, gm, issued(), opts);
		saveCharacter(old, will, a, 1, { ...issued(), concept: 'Sheriff' });
		const approved = createCharacter(old, gm, issued(), opts);
		approveCharacter(old, gm, approved);
		const granted = createCharacter(old, gm, issued(), opts);
		approveCharacter(old, gm, granted);
		grantAdvance(old, gm, granted);
		const chosen = createCharacter(old, gm, issued(12), opts);
		const plain = createCharacter(old, gm, issued(), { ownerId: will.id });
		migrate(old, 9);

		const set = (id: string) => getCharacter(old, gm, id).doc.setAdvances;
		expect([a, approved, granted, chosen, plain].map(set)).toEqual([
			undefined,
			undefined,
			16,
			12,
			16
		]);
		// Nothing else about it changed, and its player can now change what was set.
		const c = getCharacter(old, will, a);
		expect(c).toMatchObject({ version: 2, doc: { concept: 'Sheriff', targetAdvances: 18 } });
		expect(c.doc.build).toEqual(issued().build);
		const other = structuredClone(c.doc);
		if (other.build.mode === 'ledger') other.build.advances[4] = { edge: 'luck' };
		expect(saveCharacter(old, will, a, 2, other).version).toBe(3);
		expect(() => saveCharacter(old, will, granted, 2, other)).toThrow('are set');
		// Approval still locks the whole of it, and an old version does not bring the lock back.
		expect(() => saveCharacter(old, will, approved, 1, other)).toThrow('approved');
		expect(restoreVersion(old, gm, a, 1).doc.setAdvances).toBeUndefined();
	});
});

describe('veterans saved before they were rebuilt', () => {
	const ids = [
		'anathema-vice',
		'blessed-healer',
		'don-wulf',
		'lars-jorgenson',
		'sven-gheit-martel',
		'waylon-hamrick'
	];
	const quiet = () => vi.spyOn(console, 'log').mockImplementation(() => {});

	it('are rebuilt where nobody has edited them, and stay legal', () => {
		quiet();
		const db = withUsers(openDb(':memory:', 9));
		const saved = ids.map((id) => [id, createCharacter(db, will, section16(id), { veteran: id })]);
		migrate(db);
		for (const [veteranId, id] of saved) {
			const c = getCharacter(db, will, id!);
			// Exactly what adding the veteran afresh gives.
			expect(c.doc, veteranId).toEqual(veteran(veteranId)!.doc);
			// The healer was rebuilt twice.
			const v = veteranId === 'blessed-healer' ? 3 : 2;
			expect([c.version, c.settledVersion, c.status]).toEqual([v, v, 'draft']);
			expect(evaluate(c.doc, rules).ok).toBe(true);
			// Its player can go on, or go back.
			saveCharacter(db, will, c.id, v, { ...c.doc, concept: 'Mine' });
			const { build } = restoreVersion(db, will, c.id, 1).doc;
			// The note on where a build came from is not the player's to change.
			const { note } = c.doc.build as { note?: string };
			expect(build).toEqual({ ...section16(veteranId!).build, note });
		}
	});

	it("keep the player's own words and gear", () => {
		quiet();
		const db = withUsers(openDb(':memory:', 9));
		const mine = { name: 'Sister Ruth', concept: 'A healer', ties: 'Jess', notes: 'Owes $5' };
		const gear = [...section16('blessed-healer').gear, 'a tin cup'];
		const opts = { veteran: 'blessed-healer' };
		const id = createCharacter(db, will, section16('blessed-healer'), opts);
		saveCharacter(db, will, id, 1, { ...section16('blessed-healer'), ...mine, gear });
		migrate(db);
		const { doc, version } = getCharacter(db, will, id);
		expect(version).toBe(4);
		expect(doc).toEqual({ ...veteran('blessed-healer')!.doc, ...mine, gear });
	});

	it('are left alone if anyone has changed the build, or it is past a draft', () => {
		quiet();
		const db = withUsers(openDb(':memory:', 9));
		const opts = { ownerId: will.id, veteran: 'don-wulf' };
		const add = (change: (d: CharacterDoc) => void = () => {}) => {
			const doc = section16('don-wulf');
			change(doc);
			return createCharacter(db, gm, doc, opts);
		};
		const ledger = (d: CharacterDoc) => {
			if (d.build.mode !== 'ledger') throw new Error('not a ledger');
			return d.build;
		};
		const kept = [
			add((d) => ledger(d).advances.push({ edge: 'soldier' })),
			add((d) => (ledger(d).creation.coreSkill = 'riding')),
			add((d) => d.augmentations.pop()),
			add((d) => (d.targetAdvances = 20)),
			add((d) => (d.setAdvances = 16))
		];
		const approved = add();
		approveCharacter(db, gm, approved);
		const submitted = add();
		submitCharacter(db, will, submitted);
		const removed = add();
		removeCharacter(db, will, removed);
		// Not marked as a veteran: somebody's own character that happens to match.
		const plain = createCharacter(db, will, section16('don-wulf'));
		const before = [...kept, approved, submitted, plain].map((id) => getCharacter(db, gm, id));
		migrate(db);
		expect(before.map((c) => getCharacter(db, gm, c.id))).toEqual(before);
		unremoveCharacter(db, gm, removed);
		expect(getCharacter(db, gm, removed).version).toBe(1);
	});

	it('are not touched twice, nor is a veteran added since', () => {
		for (const id of ids) {
			const now = JSON.parse(JSON.stringify(veteran(id)!.doc)) as CharacterDoc;
			expect(rebuildVeteran(id, now)).toBeUndefined();
			const was = JSON.parse(JSON.stringify(section16(id))) as CharacterDoc;
			expect(rebuildVeteran(id, rebuildVeteran(id, was))).toBeUndefined();
		}
	});
});

describe('healers saved before the Hero Lab file was read', () => {
	const id = 'blessed-healer';
	/** The healer as the app offered them on 22 December 2026, with twelve Advances. */
	const twelve = (change: (d: CharacterDoc) => void = () => {}) => {
		const { build, augmentations, worn, gear, approvals } = REBUILT[id]!.now;
		const doc = CharacterDoc.parse(
			structuredClone({ ...veteran(id)!.doc, build, augmentations, worn, gear, approvals })
		);
		change(doc);
		return doc;
	};
	const ledger = (d: CharacterDoc) => {
		if (d.build.mode !== 'ledger') throw new Error('not a ledger');
		return d.build;
	};

	it('get the recorded Advances where nobody has changed the build', () => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		const db = withUsers(openDb(':memory:', 10));
		expect(ledger(twelve()).advances).toHaveLength(12);
		const a = createCharacter(db, will, twelve(), { veteran: id });
		const mine = { name: 'Sister Ruth', notes: 'Owes $5' };
		const b = createCharacter(db, will, { ...twelve(), ...mine }, { veteran: id });
		const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
		log.mockClear();
		migrate(db);
		expect(log).toHaveBeenCalledTimes(2);
		const c = getCharacter(db, will, a);
		expect(c.doc).toEqual(veteran(id)!.doc);
		expect([c.version, c.settledVersion, c.status]).toEqual([2, 2, 'draft']);
		const ev = evaluate(c.doc, rules);
		expect([ev.ok, ev.derived.arcane?.powerPoints]).toEqual([true, 20]);
		expect(ledger(c.doc).advances).toHaveLength(14);
		expect(getCharacter(db, will, b).doc).toEqual({ ...veteran(id)!.doc, ...mine });
		expect(getCharacter(db, will, don).version).toBe(1);
	});

	it('are left alone if anyone has changed the build, or it is past a draft', () => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		const db = withUsers(openDb(':memory:', 10));
		const opts = { ownerId: will.id, veteran: id };
		const add = (change?: (d: CharacterDoc) => void) =>
			createCharacter(db, gm, twelve(change), opts);
		const kept = [
			add((d) => ledger(d).advances.push({ edge: 'power-points' })),
			add((d) => (ledger(d).creation.coreSkill = 'riding')),
			add((d) => (d.targetAdvances = 20)),
			add((d) => (d.setAdvances = 12))
		];
		const approved = add();
		approveCharacter(db, gm, approved);
		const submitted = add();
		submitCharacter(db, will, submitted);
		const before = [...kept, approved, submitted].map((x) => getCharacter(db, gm, x));
		const removed = add();
		removeCharacter(db, will, removed);
		migrate(db);
		expect(before.map((c) => getCharacter(db, gm, c.id))).toEqual(before);
		unremoveCharacter(db, gm, removed);
		expect(getCharacter(db, gm, removed).version).toBe(1);
	});

	it('are not touched twice', () => {
		const now = JSON.parse(JSON.stringify(veteran(id)!.doc)) as CharacterDoc;
		expect(rebuildVeteran(id, now, REBUILT_HEALER)).toBeUndefined();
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
