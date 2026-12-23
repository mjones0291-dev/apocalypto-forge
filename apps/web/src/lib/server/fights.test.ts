import { DECK, roundsOf, type PlayState } from '@sw-char/engine';
import { describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import { bestiaryEntry } from './bestiary.ts';
import { CharacterError, createCharacter, getCharacter, saveCharacter } from './characters.ts';
import { migrate, openDb, schemaVersion, type Db } from './db.ts';
import {
	actInFight,
	createFight,
	deleteFight,
	getFight,
	gmBennies,
	listFights,
	newSession,
	renameFight,
	shuffledDeck,
	type FightRequest,
	type Who
} from './fights.ts';
import { createGroup, setMember } from './groups.ts';
import { changeCondition, conditionOf, savedState } from './play.ts';
import { veteran } from './veterans.ts';

const user = (id: string, role: 'gm' | 'player'): SessionUser => ({
	id,
	username: id,
	displayName: id,
	role
});
const gm = user('gm', 'gm');
const will = user('will', 'player');
const ann = user('ann', 'player');

function withUsers(db: Db): Db {
	const add = db.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will, ann]) add.run(u.id, u.username, u.displayName, u.role);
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

/** Don Wulf is Will's, Waylon is Ann's; a sergeant and some regulars are the GM's. */
function table() {
	const db = withUsers(openDb(':memory:'));
	const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
	const waylon = createCharacter(db, ann, veteran('waylon-hamrick')!.doc, {
		veteran: 'waylon-hamrick'
	});
	const sergeant = createCharacter(db, gm, bestiaryEntry('covenant-sergeant')!.doc);
	const regular = createCharacter(db, gm, bestiaryEntry('covenant-regular')!.doc);
	const hero = (characterId: string): Who => ({ characterId, count: 1, side: 'heroes' });
	const foe = (characterId: string, count = 1, keep = false): Who => ({
		characterId,
		count,
		side: 'foes',
		keep
	});
	const start = (...who: Who[]) => createFight(db, gm, 'Ambush', who);
	const act = (id: string, ask: FightRequest) =>
		actInFight(db, gm, id, getFight(db, gm, id).revision, ask);
	const inFight = (id: string, characterId: string) =>
		getFight(db, gm, id).fight.combatants.find((c) => c.characterId === characterId)!;
	const change = (id: string, characterId: string, patch: object) =>
		act(id, { type: 'change', id: inFight(id, characterId).id, patch });
	const state = (characterId: string): PlayState => conditionOf(db, gm, characterId)!.state;
	return { db, don, waylon, sergeant, regular, hero, foe, start, act, inFight, change, state };
}

describe('a fight', () => {
	it('starts from a group with its counts, and stands the same when read again', () => {
		const { db, don, regular, act } = table();
		const group = createGroup(db, gm, 'Patrol');
		setMember(db, gm, group, don, 1);
		setMember(db, gm, group, regular, 8);
		const id = createFight(db, gm, '', [], group);
		const view = act(id, { type: 'deal' });
		expect(view.name).toBe('Patrol');
		expect(view.fight.combatants).toHaveLength(9);
		expect(view.fight.units.map((u) => Boolean(u.card))).toEqual([true, true]);
		expect(getFight(db, gm, id)).toEqual(view);
		expect(view.log.at(-1)!.text).toMatch(/^Round 1: /);
	});

	it('writes what happens to a player character on the character, and not on the sheet', () => {
		const { db, don, sergeant, hero, foe, start, change, state } = table();
		const id = start(hero(don), foe(sergeant));
		expect(savedState(db, don)).toBeNull();
		change(id, don, { wounds: 1, shaken: true });
		change(id, sergeant, { wounds: 1 });
		expect(state(don)).toMatchObject({ wounds: 1, shaken: true });
		expect(getCharacter(db, will, don).version).toBe(1);
		// The sergeant was not to be kept.
		expect(savedState(db, sergeant)).toBeNull();
	});

	it('ends with Wounds kept and Shaken gone, for whoever is kept', () => {
		const { db, don, sergeant, hero, foe, start, act, change, state } = table();
		const id = start(hero(don), foe(sergeant, 1, true));
		change(id, don, { wounds: 2, shaken: true });
		change(id, sergeant, { wounds: 1 });
		act(id, { type: 'end' });
		expect(state(don)).toMatchObject({ wounds: 2, shaken: false });
		expect(state(sergeant).wounds).toBe(1);
		expect(listFights(db, gm)[0]!.endedAt).not.toBeNull();
		expect(status(() => act(id, { type: 'deal' }))).toBe(400);
		// The next fight takes them as they are.
		const next = start(hero(don));
		expect(getFight(db, gm, next).fight.combatants[0]!.state.wounds).toBe(2);
	});

	it('keeps the time it ended when a note is added later', () => {
		const { db, don, hero, start, act } = table();
		const id = start(hero(don));
		act(id, { type: 'end' });
		db.prepare('UPDATE fights SET ended_at = 1000 WHERE id = ?').run(id);
		expect(act(id, { type: 'note', text: 'They buried the sergeant.' }).endedAt).toBe(1000);
		act(id, { type: 'undo' });
		expect(act(id, { type: 'undo' }).endedAt).toBeNull();
	});

	it('undoes a step exactly, back to before the character came', () => {
		const { db, don, sergeant, hero, foe, start, act, change } = table();
		changeCondition(db, will, don, { wounds: 1 });
		const before = savedState(db, don);
		const id = start(foe(sergeant));
		act(id, { type: 'join', who: [hero(don)] });
		const joined = getFight(db, gm, id).fight;
		change(id, don, { wounds: 3, bleedingOut: true });
		act(id, { type: 'deal' });
		act(id, { type: 'undo' });
		act(id, { type: 'undo' });
		expect(getFight(db, gm, id).fight).toEqual(joined);
		act(id, { type: 'undo' });
		expect(savedState(db, don)).toBe(before);
		expect(conditionOf(db, will, don)!.canChange).toBe(true);
		// What was undone is kept in the record, and new steps follow it.
		expect(getFight(db, gm, id).log).toHaveLength(2);
		act(id, { type: 'join', who: [hero(don)] });
		expect(conditionOf(db, will, don)!.canChange).toBe(false);
	});

	it('undoes the end of a fight, unless someone has changed since', () => {
		const { db, don, waylon, hero, start, act, change, state } = table();
		const id = start(hero(don), hero(waylon));
		change(id, don, { wounds: 1, shaken: true });
		act(id, { type: 'end' });
		act(id, { type: 'undo' });
		expect(state(don).shaken).toBe(true);
		expect(listFights(db, gm)[0]!.endedAt).toBeNull();

		act(id, { type: 'end' });
		changeCondition(db, will, don, { wounds: 0 });
		expect(status(() => act(id, { type: 'undo' }))).toBe(409);
		changeCondition(db, will, don, { wounds: 1 });
		const other = start(hero(waylon));
		expect(status(() => act(id, { type: 'undo' }))).toBe(409);
		// A refusal changes nothing.
		expect(getFight(db, gm, id).fight.ended).toBe(true);
		expect(conditionOf(db, gm, waylon)!.fight?.id).toBe(other);
		expect(conditionOf(db, gm, don)!.inFight).toBe(false);
	});

	it('keeps a character in one open fight at a time', () => {
		const { don, regular, hero, foe, start, act } = table();
		const id = start(hero(don), foe(regular, 3));
		expect(status(() => start(hero(don)))).toBe(409);
		// Regulars are any regulars.
		start(foe(regular, 5));
		act(id, { type: 'leave', ids: [getOnly(act(id, { type: 'note', text: 'Don runs.' }), don)] });
		expect(status(() => start(hero(don)))).toBeUndefined();
	});
	const getOnly = (v: ReturnType<typeof getFight>, characterId: string) =>
		v.fight.combatants.find((c) => c.characterId === characterId)!.id;

	it('refuses a change made to a fight that has moved on', () => {
		const { db, don, hero, start, act } = table();
		const id = start(hero(don));
		const { revision } = getFight(db, gm, id);
		act(id, { type: 'deal' });
		expect(status(() => actInFight(db, gm, id, revision, { type: 'next' }))).toBe(409);
		expect(status(() => actInFight(db, gm, id, undefined, { type: 'next' }))).toBe(409);
	});

	it('fights with the sheet it came with until told otherwise', () => {
		const { db, don, hero, start, act, inFight } = table();
		const id = start(hero(don));
		const c = getCharacter(db, will, don);
		saveCharacter(db, will, don, c.version, { ...c.doc, gear: ['a stick'] });
		const view = getFight(db, gm, id);
		expect(inFight(id, don).version).toBe(1);
		expect(view.versions[don]).toBe(2);
		expect(inFight(id, don).profile.gear.guns.length).toBeGreaterThan(0);
		act(id, { type: 'sheet', characterId: don });
		expect(inFight(id, don)).toMatchObject({ version: 2, profile: { gear: { guns: [] } } });
	});

	it('is for the GM alone, and takes only what it knows', () => {
		const { db, don, regular, hero, foe, start } = table();
		const id = start(hero(don));
		const { revision } = getFight(db, gm, id);
		expect(status(() => listFights(db, will))).toBe(403);
		expect(status(() => getFight(db, will, id))).toBe(403);
		expect(status(() => actInFight(db, will, id, revision, { type: 'deal' }))).toBe(403);
		expect(status(() => createFight(db, will, 'x', [hero(don)]))).toBe(403);
		expect(status(() => newSession(db, will, 3))).toBe(403);
		for (const bad of [
			{ type: 'win' },
			{ type: 'deal', cards: {} },
			{ type: 'change', id: 'x', patch: { hp: 3 } },
			{ type: 'join', who: [{ ...foe(regular), count: 1000 }] },
			null
		])
			expect(
				status(() => actInFight(db, gm, id, revision, bad)),
				JSON.stringify(bad)
			).toBe(400);
		expect(status(() => start(foe(regular, 0)))).toBe(400);
		expect(status(() => start(hero('nobody')))).toBe(404);
		expect(status(() => start())).toBe(400);
		expect(listFights(db, gm)).toHaveLength(1);
	});

	it('is renamed, and deleted once it is over', () => {
		const { db, don, hero, start, act, change, state } = table();
		const id = start(hero(don));
		renameFight(db, gm, id, 'The ford');
		expect(status(() => deleteFight(db, gm, id))).toBe(400);
		change(id, don, { wounds: 1 });
		act(id, { type: 'end' });
		deleteFight(db, gm, id);
		expect(listFights(db, gm)).toEqual([]);
		expect(state(don).wounds).toBe(1);
	});
});

describe('a session', () => {
	it("starts everyone's Bennies again, in a fight and out of it, and the GM's", () => {
		const { db, don, waylon, hero, start, change, state } = table();
		const full = state(don).bennies;
		changeCondition(db, ann, waylon, { bennies: 0 });
		const id = start(hero(don));
		change(id, don, { bennies: 0, wounds: 1 });
		newSession(db, gm, 6);
		expect(state(don)).toMatchObject({ bennies: full, wounds: 1 });
		expect(savedState(db, waylon)).toBeNull();
		expect(getFight(db, gm, id).fight.pool).toBe(6);
		expect(gmBennies(db)).toBe(6);
	});

	it("carries the GM's Bennies from fight to fight", () => {
		const { db, don, hero, start, act } = table();
		newSession(db, gm, 5);
		const id = start(hero(don));
		act(id, { type: 'pool', n: 2 });
		act(id, { type: 'end' });
		expect(getFight(db, gm, start(hero(don))).fight.pool).toBe(2);
	});
});

describe('how a character stands', () => {
	it("is its player's and the GM's to change, outside a fight", () => {
		const { db, don, hero, start, act } = table();
		expect(changeCondition(db, will, don, { wounds: 1 }).wounds).toBe(1);
		expect(changeCondition(db, gm, don, { wounds: 2 }).wounds).toBe(2);
		db.prepare("UPDATE characters SET visibility = 'party' WHERE id = ?").run(don);
		// The party sees the sheet, and not this.
		expect(conditionOf(db, ann, don)).toBeUndefined();
		expect(status(() => changeCondition(db, ann, don, { wounds: 0 }))).toBe(403);
		expect(status(() => changeCondition(db, will, don, { wounds: 'none' }))).toBe(400);
		const id = start(hero(don));
		expect(status(() => changeCondition(db, will, don, { wounds: 0 }))).toBe(409);
		expect(status(() => changeCondition(db, gm, don, { wounds: 0 }))).toBe(409);
		// Its player learns that it is in a fight, and not which.
		expect(conditionOf(db, will, don)).toMatchObject({ inFight: true, canChange: false });
		expect(conditionOf(db, will, don)!.fight).toBeUndefined();
		act(id, { type: 'end' });
		expect(changeCondition(db, will, don, { wounds: 0 }).wounds).toBe(0);
		// As good as new, it follows its sheet again.
		expect(savedState(db, don)).toBeNull();
	});
});

describe('a sheet that goes down after it was approved', () => {
	/** Anathema Vice, approved, without the Advance that gave more Power Points. */
	function anathema() {
		const t = table();
		const id = createCharacter(t.db, will, veteran('anathema-vice')!.doc, {
			veteran: 'anathema-vice'
		});
		t.db.prepare("UPDATE characters SET status = 'approved' WHERE id = ?").run(id);
		const cut = () => {
			const c = getCharacter(t.db, gm, id);
			if (c.doc.build.mode !== 'ledger') throw new Error('not a ledger');
			const advances = c.doc.build.advances.filter(
				(a) => !('edge' in a && a.edge === 'power-points')
			);
			expect(advances.length).toBeLessThan(c.doc.build.advances.length);
			saveCharacter(t.db, gm, id, c.version, { ...c.doc, build: { ...c.doc.build, advances } });
		};
		return { ...t, id, cut };
	}

	it('brings saved Power Points down with it, and leaves the rest', () => {
		const { db, id, cut, state } = anathema();
		const full = state(id).powerPoints;
		changeCondition(db, will, id, { powerPoints: full - 1, wounds: 2 });
		cut();
		const { profile } = conditionOf(db, will, id)!;
		expect(profile.powerPoints).toBeLessThan(full - 1);
		expect(state(id)).toMatchObject({ powerPoints: profile.powerPoints, wounds: 2 });
		expect(changeCondition(db, will, id, { bennies: 1 }).incapacitated).toBe(false);
	});

	it('changes nothing in a fight until the newer sheet is taken, and can be undone', () => {
		const { db, id, cut, hero, start, act, change, inFight, state } = anathema();
		const fight = start(hero(id));
		change(fight, id, { wounds: 1 });
		const before = inFight(fight, id);
		cut();
		expect(inFight(fight, id)).toEqual(before);
		act(fight, { type: 'sheet', characterId: id });
		const after = inFight(fight, id);
		expect(after.state.powerPoints).toBe(after.profile.powerPoints);
		expect(after.state.powerPoints).toBeLessThan(before.state.powerPoints);
		act(fight, { type: 'undo' });
		expect(inFight(fight, id)).toEqual(before);
		// Ended on the old sheet, the character comes back to what the new one allows.
		act(fight, { type: 'end' });
		expect(state(id)).toMatchObject({ wounds: 1, powerPoints: after.profile.powerPoints });
		act(fight, { type: 'undo' });
		expect(getFight(db, gm, fight).fight.ended).toBe(false);
	});

	it('fights on with a skill the campaign has since dropped', () => {
		const { db, sergeant, start, foe, inFight } = table();
		const c = getCharacter(db, gm, sergeant);
		if (c.doc.build.mode !== 'sheet') throw new Error('not a sheet');
		const skills = [...c.doc.build.skills, { id: 'psionics', die: 8 as const }];
		const doc = JSON.stringify({ ...c.doc, build: { ...c.doc.build, skills } });
		db.prepare('UPDATE character_versions SET document = ? WHERE character_id = ?').run(
			doc,
			sergeant
		);
		expect(inFight(start(foe(sergeant)), sergeant).profile.name).toBe(c.doc.name);
	});
});

describe('the deck', () => {
	it('is a full one, shuffled evenly enough', () => {
		const first = new Map<string, number>();
		for (let i = 0; i < 5400; i++) {
			const deck = shuffledDeck();
			if (i < 50) expect(new Set(deck).size).toBe(DECK.length);
			first.set(deck[0]!, (first.get(deck[0]!) ?? 0) + 1);
		}
		// About 100 of each; chi-squared with 53 degrees of freedom passes 110 once in 100,000.
		const chi = DECK.reduce((n, c) => n + ((first.get(c) ?? 0) - 100) ** 2 / 100, 0);
		expect(chi).toBeLessThan(110);
	});
});

describe('migration 12', () => {
	it('leaves every sheet of an older database as it was', () => {
		const db = withUsers(openDb(':memory:', 11));
		const old = () =>
			JSON.stringify([
				db.prepare('SELECT * FROM characters ORDER BY id').all(),
				db.prepare('SELECT * FROM character_versions ORDER BY character_id, version').all(),
				db.prepare('SELECT * FROM group_members').all()
			]);
		const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
		createCharacter(db, gm, bestiaryEntry('covenant-regular')!.doc);
		const before = old();
		migrate(db);
		expect(old()).toBe(before);
		expect(schemaVersion).toBe(12);
		expect(conditionOf(db, will, don)!.state.wounds).toBe(0);
	});
});

describe('attacks and rolls in a fight', () => {
	it('rolls an attack, spends its rounds on the character, and undoes it exactly', () => {
		const { db, don, sergeant, hero, foe, start, act, inFight, state } = table();
		const id = start(hero(don), foe(sergeant));
		const { fight } = getFight(db, gm, id);
		const him = inFight(id, don);
		const arms = fight.fighters[`${don}@1`]!.arms;
		const gun = arms.find((a) => a.gun && a.rof >= 2)!;
		const before = getFight(db, gm, id);
		const view = act(id, {
			type: 'attack',
			by: [him.id],
			arm: gun.key,
			at: [{ id: inFight(id, sergeant).id, dice: 2 }],
			options: { rof: 2 },
			typed: [{ dice: [9, 11], wild: 5 }]
		});
		expect(view.fight.matter).toMatchObject({ kind: 'attack' });
		const loaded = (n: number) => state(don).guns[gun.gun!]?.loaded === n;
		const capacity = him.profile.gear.guns.find((g) => g.key === gun.gun)!.capacity;
		expect(loaded(capacity - 5)).toBe(true);
		// The one count of that kind falls with it.
		const { ammo } = him.profile.gear.guns.find((g) => g.key === gun.gun)!;
		const count = (s: PlayState) => roundsOf(s, him.profile).find((r) => r.kind === ammo)!.total;
		expect(count(state(don))).toBe(count(him.state) - 5);
		act(id, { type: 'damage', shots: [0, 1], typed: [20, 20] });
		act(id, { type: 'take', shots: [0, 1] });
		expect(inFight(id, sergeant).state.wounds).toBeGreaterThan(0);
		for (let i = 0; i < 3; i++) act(id, { type: 'undo' });
		expect(getFight(db, gm, id).fight).toEqual(before.fight);
		expect(state(don).guns[gun.gun!]?.loaded ?? capacity).toBe(capacity);
	});
	it('refuses what is not an ask, and says why one cannot be done', () => {
		const { don, sergeant, hero, foe, start, act, inFight } = table();
		const id = start(hero(don), foe(sergeant));
		expect(status(() => act(id, { type: 'attack', by: [], arm: 'x', at: [] }))).toBe(400);
		expect(() =>
			act(id, {
				type: 'attack',
				by: [inFight(id, don).id],
				arm: 'no such thing',
				at: [{ id: inFight(id, sergeant).id }]
			})
		).toThrow(/no longer on the sheet/);
	});
	it('opens a fight begun before the app rolled attacks, and takes the sheets again', () => {
		const { db, don, sergeant, hero, foe, start, act, inFight } = table();
		const id = start(hero(don), foe(sergeant));
		const rows = db
			.prepare('SELECT seq, step FROM fight_steps WHERE fight_id = ?')
			.all(id) as unknown as { seq: number; step: string }[];
		for (const r of rows) {
			const step = JSON.parse(r.step);
			delete step.fighters;
			for (const c of step.combatants ?? [])
				for (const k of ['used', 'posture', 'boosts', 'owes', 'gained']) delete c[k];
			db.prepare('UPDATE fight_steps SET step = ? WHERE fight_id = ? AND seq = ?').run(
				JSON.stringify(step),
				id,
				r.seq
			);
		}
		act(id, { type: 'deal' });
		const fear: FightRequest = {
			type: 'check',
			who: [inFight(id, don).id],
			as: 'fear',
			fear: 0
		};
		expect(() => act(id, fear)).toThrow(/sheet again/);
		act(id, { type: 'sheet', characterId: don });
		expect(act(id, fear).fight.matter).toMatchObject({ kind: 'check', as: 'fear' });
	});
});
