import { evaluate, isPerson, Rules } from '@sw-char/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import { CharacterError, createCharacter, getCharacter, listCharacters } from './characters.ts';
import { openDb, type Db } from './db.ts';
import {
	archetypesFor,
	make,
	makeSquad,
	nextSeed,
	readRequest,
	readSquad,
	squadName,
	squads
} from './generator.ts';
import { createSquad, getGroup, listGroups } from './groups.ts';
import { rules, rulesetFor } from './ruleset.ts';

const user = (id: string, role: 'gm' | 'player'): SessionUser => ({
	id,
	username: id,
	displayName: id,
	role
});
const gm = user('gm', 'gm');
const will = user('will', 'player');
const q = (fields: Record<string, string> = {}) => new URLSearchParams({ seed: 'abc', ...fields });
const status = (work: () => unknown): number | undefined => {
	try {
		work();
	} catch (err) {
		if (err instanceof CharacterError) return err.status;
		throw err;
	}
	return undefined;
};

let db: Db;
beforeEach(() => {
	db = openDb(':memory:');
	const add = db.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will]) add.run(u.id, u.username, u.displayName, u.role);
});

describe('what a player may generate', () => {
	it("has none of the GM's archetypes, in the list or by name", () => {
		const open = archetypesFor('player');
		expect(open.length).toBeGreaterThan(12);
		expect(open.every((a) => !a.gm && isPerson(a))).toBe(true);
		const listed = open.map((a) => `${a.id} ${a.name} ${a.group} ${a.summary}`).join(' ');
		expect(listed).not.toMatch(/covenant-|werewol|sidhe|zombie|Section 24/i);
		const secret = archetypesFor('gm').filter((a) => a.gm);
		expect(secret.length).toBeGreaterThan(20);
		for (const a of secret)
			expect(
				status(() => readRequest(q({ archetype: a.id }), 'player')),
				a.id
			).toBe(404);
		// Refused in the same words as one that does not exist.
		const refusal = (id: string) => {
			try {
				readRequest(q({ archetype: id }), 'player');
			} catch (err) {
				return (err as Error).message;
			}
			return undefined;
		};
		expect(refusal('covenant-ss')).toBe(refusal('nobody'));
	});

	it('is a player character whatever the address says', () => {
		const r = readRequest(q({ archetype: 'rancher', kind: 'npc', wild: 'no' }), 'player');
		const { doc } = make(r);
		expect([doc.kind, doc.wildCard]).toEqual(['pc', true]);
		const id = createCharacter(db, will, doc);
		const c = getCharacter(db, will, id);
		expect([c.ownerId, c.status, evaluate(c.doc, rules).ok]).toEqual(['will', 'draft', true]);
	});

	// A hundred Advances is slow to make, so each archetype has a test, and a limit, of its own.
	describe("has nothing the players' ruleset lacks, at a hundred Advances as at any level", () => {
		const theirs = new Rules(rulesetFor('player'));
		it.each(archetypesFor('player').map((a) => a.id))('%s', { timeout: 60_000 }, (archetype) => {
			for (let i = 0; i < 30; i++) {
				const seed = `high ${i}`;
				const { doc } = make(readRequest(q({ archetype, advances: '100', seed }), 'player'));
				const bad = evaluate(doc, theirs).issues.filter((x) => x.severity !== 'info');
				expect(bad, seed).toEqual([]);
			}
		});
	});

	it('is never a squad', () => {
		const members = makeSquad(readSquad(q()));
		expect(status(() => createSquad(db, will, 'Mine', members))).toBe(403);
		expect(listCharacters(db, gm)).toEqual([]);
		expect(listGroups(db, gm)).toEqual([]);
	});
});

describe('a request', () => {
	it('is set right where it does not fit', () => {
		const level = (fields: Record<string, string>) => readRequest(q(fields), 'gm').advances;
		expect(level({ archetype: 'rancher', advances: '-3' })).toBe(0);
		expect(level({ archetype: 'rancher', advances: 'many' })).toBe(0);
		expect(level({ archetype: 'rancher', advances: '1000' })).toBe(100);
		expect(level({ archetype: 'rancher', advances: '27' })).toBe(27);
		// A profile is never given fewer than it is printed with, and starts a little past that.
		expect(level({ archetype: 'covenant-regular', advances: '1' })).toBe(4);
		expect(level({ archetype: 'covenant-regular' })).toBe(6);
		const r = readRequest(q({ archetype: 'zombie', kind: 'pc', sex: 'x', age: 'y' }), 'gm');
		expect([r.kind, r.wildCard, r.sex, r.age]).toEqual(['npc', false, '', '']);
		expect(readSquad(q({ more: '9999' })).more).toBe(40);
	});

	it('gives the character that was shown when it is saved', () => {
		const fields = { archetype: 'raider-boss', advances: '9', sex: 'woman' };
		const shown = readRequest(q(fields), 'gm');
		const saved = readRequest(q({ ...fields, seed: shown.seed }), 'gm');
		expect(make(saved)).toEqual(make(shown));
	});

	it('can go to a hundred Advances', () => {
		for (const a of archetypesFor('gm')) {
			const { doc } = make(readRequest(q({ archetype: a.id, advances: '100' }), 'gm'));
			const known = isPerson(a) || ['blood-regulator', 'covenant-ss'].includes(a.id);
			const bad = evaluate(doc, rules).issues.filter((i) => i.severity !== 'info');
			if (isPerson(a) || !known) expect(bad, a.id).toEqual([]);
			else expect(bad.length, a.id).toBeLessThanOrEqual(1);
		}
	});

	it('rolls again only what is not kept', () => {
		const next = nextSeed('aaaa-bbbb-cccc-dddd', ['person', 'hindrances']).split('-');
		expect(next.slice(0, 2)).toEqual(['aaaa', 'bbbb']);
		expect(next[3]).not.toBe('dddd');
		expect(nextSeed('', ['person'])).toMatch(/^\w{4}-\w{4}-\w{4}-\w{4}$/);
	});
});

describe('squads', () => {
	it('go on the roster as a group: a sergeant and eight regulars', () => {
		const r = readSquad(q({ squad: 'covenant-squad' }));
		const members = makeSquad(r);
		const id = createSquad(db, gm, squadName(r, members), members);
		const group = getGroup(db, gm, id);
		expect(group.name).toMatch(/^Covenant squad \(Sergeant .+\)$/);
		const roster = listCharacters(db, gm);
		const counts = group.members.map((m) => {
			const c = roster.find((x) => x.id === m.characterId)!;
			return [c.doc.wildCard ? 'Wild Card' : c.doc.name, m.count];
		});
		expect(counts.sort()).toEqual([
			['Covenant regular', 8],
			['Wild Card', 1]
		]);
		expect(listCharacters(db, will)).toEqual([]);
	});

	it('are all made and saved', () => {
		for (const s of squads) {
			const r = readSquad(q({ squad: s.id, more: '2' }));
			createSquad(db, gm, s.name, makeSquad(r));
		}
		expect(listGroups(db, gm)).toHaveLength(squads.length);
	});
});
