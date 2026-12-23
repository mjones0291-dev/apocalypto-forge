import { describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import { bestiaryEntry } from './bestiary.ts';
import { CharacterError, createCharacter } from './characters.ts';
import { openDb } from './db.ts';
import { actInFight, createFight, getFight, type FightRequest, type Who } from './fights.ts';
import { liveFight } from './live.ts';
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

/** Don Wulf is Will's, Waylon is Ann's; a sergeant and four regulars wait in ambush. */
function table() {
	const db = openDb(':memory:');
	const add = db.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will, ann]) add.run(u.id, u.username, u.displayName, u.role);
	const make = (u: SessionUser, id: string) =>
		createCharacter(db, u, veteran(id)!.doc, { veteran: id });
	const don = make(will, 'don-wulf');
	const waylon = make(ann, 'waylon-hamrick');
	const beast = (id: string, name: string) =>
		createCharacter(db, gm, { ...bestiaryEntry(id)!.doc, name, notes: 'SECRET notes' });
	const sergeant = beast('covenant-sergeant', 'SECRET Sergeant');
	const regular = beast('covenant-regular', 'SECRET Regular');
	const start = (name: string, ...who: Who[]) => createFight(db, gm, name, who);
	const act = (id: string, ask: FightRequest) =>
		actInFight(db, gm, id, getFight(db, gm, id).revision, ask);
	const idOf = (id: string, name: string) =>
		getFight(db, gm, id).fight.combatants.find((c) => c.name.includes(name))!.id;
	const hero = (characterId: string): Who => ({ characterId, count: 1, side: 'heroes' });
	const ambush = () =>
		start(
			'SECRET ambush',
			hero(don),
			hero(waylon),
			{ characterId: sergeant, count: 1, side: 'foes' },
			{ characterId: regular, count: 4, side: 'foes' }
		);
	const names = (u: SessionUser) =>
		liveFight(db, u).view?.turns.flatMap((t) => t.who.map((c) => c.name));
	return { db, don, waylon, start, act, idOf, hero, ambush, names };
}
const status = (work: () => unknown) => {
	try {
		work();
	} catch (err) {
		if (err instanceof CharacterError) return err.status;
		throw err;
	}
	return undefined;
};

describe('the fight as players follow it', () => {
	it('is there only while the GM shares it and it is open', () => {
		const { db, act, ambush } = table();
		const none = liveFight(db, will);
		expect(none.view).toBeNull();
		const id = ambush();
		expect(liveFight(db, will)).toEqual(none);
		act(id, { type: 'share', on: true });
		expect(liveFight(db, will).view).not.toBeNull();
		act(id, { type: 'share', on: false });
		expect(liveFight(db, will)).toEqual(none);
		act(id, { type: 'undo' });
		expect(liveFight(db, will).view).not.toBeNull();
		act(id, { type: 'end' });
		expect(liveFight(db, will)).toEqual(none);
	});

	it("holds nothing of the GM's, whatever has happened", () => {
		const { db, act, idOf, ambush, names } = table();
		const id = ambush();
		act(id, { type: 'share', on: true });
		act(id, { type: 'deal' });
		act(id, { type: 'note', text: 'SECRET note' });
		act(id, { type: 'rename', id: idOf(id, 'Regular 2'), name: 'SECRET Regular 2, the spy' });
		act(id, {
			type: 'change',
			id: idOf(id, 'Sergeant'),
			patch: { conditions: [{ name: 'SECRET poison' }], wounds: 1 }
		});
		expect(names(will)).toHaveLength(2);
		const { fight } = getFight(db, gm, id);
		for (const u of [will, ann, gm]) {
			const sent = JSON.stringify(liveFight(db, u));
			expect(sent).not.toMatch(/SECRET/);
			for (const c of fight.combatants)
				if (!c.shown) expect(sent).not.toMatch(new RegExp(`${c.id}|${c.unit}|${c.characterId}`));
		}
		act(id, {
			type: 'show',
			who: [
				{ ids: [idOf(id, 'Sergeant')], name: 'a big man' },
				{ ids: fight.combatants.filter((c) => /Regular/.test(c.name)).map((c) => c.id) }
			]
		});
		expect(names(will)!.sort()).toEqual(
			['Don Wulf', 'Foe 1', 'Foe 2', 'Foe 3', 'Foe 4', 'Waylon Hamrick', 'a big man'].sort()
		);
		expect(JSON.stringify(liveFight(db, will))).not.toMatch(/SECRET/);
	});

	it('gives each player their own character in full, and no one else', () => {
		const { db, don, waylon, act, ambush } = table();
		act(ambush(), { type: 'share', on: true });
		const mine = (u: SessionUser) => liveFight(db, u).view!.mine.map((m) => m.characterId);
		expect(mine(will)).toEqual([don]);
		expect(mine(ann)).toEqual([waylon]);
		// The GM sees what a player with nobody in it would.
		expect(mine(gm)).toEqual([]);
		expect(JSON.stringify(liveFight(db, will))).not.toContain(waylon);
	});

	it('has a new key for what a player can see, and the same one for what they cannot', () => {
		const { db, act, idOf, ambush } = table();
		const id = ambush();
		act(id, { type: 'share', on: true });
		const { key } = liveFight(db, will);
		act(id, { type: 'change', id: idOf(id, 'Sergeant'), patch: { shaken: true } });
		act(id, { type: 'note', text: 'They wait.' });
		act(id, { type: 'pool', n: 7 });
		act(id, { type: 'leave', ids: [idOf(id, 'Regular 4')] });
		expect(liveFight(db, will).key).toBe(key);
		// Ann is not told that Will has fewer Bennies.
		const hers = liveFight(db, ann).key;
		act(id, { type: 'change', id: idOf(id, 'Don'), patch: { bennies: 0 } });
		expect(liveFight(db, ann).key).toBe(hers);
		expect(liveFight(db, will).key).not.toBe(key);
	});

	it('is the one with their character in it, or else the newest', () => {
		const { db, don, waylon, start, hero, act, names } = table();
		const his = start('one', hero(don));
		const hers = start('two', hero(waylon));
		db.prepare('UPDATE fights SET created_at = 1 WHERE id = ?').run(his);
		for (const id of [his, hers]) act(id, { type: 'share', on: true });
		expect(names(will)).toEqual(['Don Wulf']);
		expect(names(ann)).toEqual(['Waylon Hamrick']);
		expect(names(gm)).toEqual(['Waylon Hamrick']);
	});

	it('can be looked at beforehand by the GM alone', () => {
		const { db, ambush, act } = table();
		const id = ambush();
		expect(liveFight(db, gm, id).view!.turns).toHaveLength(2);
		expect(status(() => liveFight(db, will, id))).toBe(403);
		expect(status(() => liveFight(db, gm, 'no such'))).toBe(404);
		act(id, { type: 'end' });
		expect(status(() => liveFight(db, gm, id))).toBe(404);
	});

	it('opens for a fight begun before players could watch, with its foes hidden', () => {
		const { db, act, ambush, names } = table();
		const id = ambush();
		const rows = db
			.prepare('SELECT seq, step FROM fight_steps WHERE fight_id = ?')
			.all(id) as unknown as { seq: number; step: string }[];
		for (const r of rows) {
			const step = JSON.parse(r.step);
			for (const c of step.combatants ?? []) for (const k of ['shown', 'reveal']) delete c[k];
			db.prepare('UPDATE fight_steps SET step = ? WHERE fight_id = ? AND seq = ?').run(
				JSON.stringify(step),
				id,
				r.seq
			);
		}
		act(id, { type: 'share', on: true });
		expect(names(will)!.sort()).toEqual(['Don Wulf', 'Waylon Hamrick']);
	});
});
