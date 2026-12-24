import { blankMap, groundAt, paintMap } from '@sw-char/engine';
import { describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import { bestiaryEntry } from './bestiary.ts';
import { CharacterError, createCharacter } from './characters.ts';
import { openDb } from './db.ts';
import { actInFight, createFight, getFight, type FightRequest } from './fights.ts';
import { liveFight, playInFight } from './live.ts';
import { addMap, blankFrom, deleteMap, getMap, listMaps, saveMap } from './maps.ts';
import { veteran } from './veterans.ts';

const user = (id: string, role: 'gm' | 'player'): SessionUser => ({
	id,
	username: id,
	displayName: id,
	role
});
const gm = user('gm', 'gm');
const will = user('will', 'player');

function table() {
	const db = openDb(':memory:');
	const add = db.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will]) add.run(u.id, u.username, u.displayName, u.role);
	return db;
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

describe("the GM's maps", () => {
	it('are made, changed, listed and deleted', () => {
		const db = table();
		const id = addMap(db, gm, blankFrom(' The ford ', 61, 40, 'yards'));
		expect(listMaps(db, gm)).toMatchObject([{ id, name: 'The ford', w: 31, h: 20 }]);
		const { map, revision } = getMap(db, gm, id);
		const next = paintMap(map, [[0, 0, 4]], { difficult: true });
		expect(saveMap(db, gm, id, revision, { ...next, name: 'The mill' })).toBe(revision + 1);
		expect(getMap(db, gm, id).map).toEqual({ ...next, name: 'The mill' });
		// An older window does not undo it.
		expect(status(() => saveMap(db, gm, id, revision, map))).toBe(409);
		deleteMap(db, gm, id);
		expect(status(() => getMap(db, gm, id))).toBe(404);
	});

	it('are the business of the GM alone, and only maps', () => {
		const db = table();
		const id = addMap(db, gm, blankMap(5, 5, 'Barn'));
		for (const work of [
			() => listMaps(db, will),
			() => getMap(db, will, id),
			() => addMap(db, will, blankMap(5, 5, 'Mine')),
			() => saveMap(db, will, id, 1, blankMap(5, 5, 'Mine')),
			() => deleteMap(db, will, id)
		])
			expect(status(work)).toBe(403);
		for (const work of [
			() => addMap(db, gm, null),
			() => addMap(db, gm, { ...blankMap(5, 5, 'Barn'), rows: [] }),
			() => addMap(db, gm, blankMap(5, 5, ' ')),
			() => blankFrom('Barn', 500, 5, 'yards'),
			() => blankFrom('Barn', NaN, 5, 'squares')
		])
			expect(status(work)).toBe(400);
	});
});

describe('a map in a saved fight', () => {
	function fight() {
		const db = table();
		const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
		const foe = createCharacter(db, gm, bestiaryEntry('covenant-regular')!.doc);
		const id = createFight(db, gm, 'Ambush', [
			{ characterId: don, count: 1, side: 'heroes' },
			{ characterId: foe, count: 2, side: 'foes' }
		]);
		const act = (ask: FightRequest) =>
			actInFight(db, gm, id, getFight(db, gm, id).revision, ask).fight;
		const him = getFight(db, gm, id).fight.combatants.find((c) => c.characterId === don)!.id;
		return { db, id, act, him };
	}

	it('is a copy: neither changes the other', () => {
		const { db, act } = fight();
		const saved = addMap(db, gm, blankMap(12, 8, 'SECRET barn'));
		const f = act({ type: 'map', id: saved });
		expect(f.map).toMatchObject({ name: 'SECRET barn', w: 12, h: 8 });
		const g = act({ type: 'paint', runs: [[1, 1, 2]], paint: { cover: -6 } });
		expect(groundAt(g.map!, 1, 1)).toEqual({ cover: -6 });
		expect(getMap(db, gm, saved).map).toEqual(blankMap(12, 8, 'SECRET barn'));
		deleteMap(db, gm, saved);
		expect(act({ type: 'light', light: -2 }).map).toEqual(g.map);
		// As it was before the stroke.
		act({ type: 'undo' });
		expect(act({ type: 'undo' }).map).toEqual(f.map);
	});

	it('is made on the spot, shown to players, and put away', () => {
		const { db, act, him } = fight();
		act({ type: 'share', on: true });
		act({ type: 'map', blank: { name: 'SECRET', w: 40, h: 21, unit: 'yards' } });
		act({ type: 'place', ids: [him], at: { x: 3, y: 4 } });
		expect(liveFight(db, will).view!.map).toBeUndefined();
		act({ type: 'mapseen', on: true });
		const live = liveFight(db, will);
		expect(live.view!.map).toMatchObject({ w: 20, h: 11, tokens: [{ id: him, x: 3, y: 4 }] });
		expect(JSON.stringify(live)).not.toContain('SECRET');
		expect(act({ type: 'map' }).map).toBeUndefined();
		expect(liveFight(db, will).view!.map).toBeUndefined();
	});

	it('does not stand in the way of a player, nor of undoing what one did', () => {
		const { db, id, act, him } = fight();
		act({ type: 'share', on: true });
		act({ type: 'map', blank: { name: '', w: 20, h: 20, unit: 'squares' } });
		const live = liveFight(db, will);
		// A token moved since the player looked is no reason to refuse them.
		act({ type: 'place', ids: [him], at: { x: 3, y: 4 } });
		playInFight(db, will, him, live.stamps[him], { do: 'benny', on: 'story', why: 'luck' });
		const theirs = getFight(db, gm, id).log.at(-1)!;
		expect(theirs.by).toBe('will');
		act({ type: 'place', ids: [him], at: { x: 5, y: 4 } });
		const now = act({ type: 'undo', seq: theirs.seq });
		expect(now.combatants.find((c) => c.id === him)!.at).toEqual({ x: 5, y: 4 });
		expect(getFight(db, gm, id).log.some((l) => l.seq === theirs.seq)).toBe(false);
	});

	it('refuses what is no map, and what is off it', () => {
		const { act, him } = fight();
		expect(status(() => act({ type: 'map', id: 'none' }))).toBe(404);
		expect(
			status(() => act({ type: 'map', blank: { name: '', w: 0, h: 9, unit: 'squares' } }))
		).toBe(400);
		act({ type: 'map', blank: { name: '', w: 9, h: 9, unit: 'squares' } });
		expect(status(() => act({ type: 'place', ids: [him], at: { x: 9, y: 0 } }))).toBe(400);
		expect(
			status(() => act({ type: 'paint', runs: [[0, 0, 1]], paint: { cover: -3 } } as FightRequest))
		).toBe(400);
	});
});
