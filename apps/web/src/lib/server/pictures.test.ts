import { mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	blankMap,
	paintMap,
	resizeMap,
	tileOf,
	tilesOf,
	pixelsPer,
	type FightMap,
	type Picture
} from '@sw-char/engine';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import { CharacterError, createCharacter } from './characters.ts';
import { config } from './config.ts';
import { openDb } from './db.ts';
import { actInFight, createFight, deleteFight, getFight, type FightRequest } from './fights.ts';
import { liveFight, mapShownTo } from './live.ts';
import { addMap, deleteMap, getMap, saveMap } from './maps.ts';
import { addTile, isWhole, seenTile, startPicture, sweep, wholeTile } from './pictures.ts';
import { veteran } from './veterans.ts';

const before = config.dataDir;
beforeAll(() => {
	config.dataDir = mkdtempSync(path.join(tmpdir(), 'forge-pictures-'));
});
afterAll(() => {
	rmSync(config.dataDir, { recursive: true, force: true });
	config.dataDir = before;
});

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
type Db = ReturnType<typeof table>;
const status = async (work: () => unknown) => {
	try {
		await work();
	} catch (err) {
		if (err instanceof CharacterError) return err.status;
		throw err;
	}
	return undefined;
};

const RED = { r: 220, g: 30, b: 30 };
const plain = (width: number, height: number, format: 'webp' | 'jpeg' | 'png' = 'webp') =>
	sharp({ create: { width, height, channels: 3, background: RED } })
		[format]()
		.toBuffer();
/** A picture that is red all over. */
async function red(db: Db, w: number, h: number, px = 16): Promise<Picture> {
	const p = startPicture(db, gm, { w, h, px });
	for (const t of tilesOf(p)) {
		const at = tileOf(p, t.size, t.x, t.y)!;
		const each = pixelsPer(p, t.size);
		await addTile(gm, p.id, t.size, t.x, t.y, await plain(at.w * each, at.h * each));
	}
	return p;
}
/** Whether the square is red to its corners, or shows none of it. */
async function squareOf(data: Buffer, x: number, y: number, px: number) {
	const { data: raw, info } = await sharp(data).raw().toBuffer({ resolveWithObject: true });
	// By brightness: webp keeps color more coarsely, so at an edge it runs over by a pixel.
	const bright = [0, px - 1].flatMap((dy) =>
		[0, px - 1].map((dx) => {
			const at = ((y * px + dy) * info.width + x * px + dx) * info.channels;
			return 0.3 * raw[at]! + 0.59 * raw[at + 1]! + 0.11 * raw[at + 2]!;
		})
	);
	return bright.every((n) => n < 110) ? 'red' : bright.every((n) => n > 140) ? 'covered' : 'mixed';
}
const folders = () => readdirSync(path.join(config.dataDir, 'pictures'));
const days = (n: number) => Date.now() + n * 24 * 60 * 60 * 1000;

describe('a picture', () => {
	it('is taken tile by tile, and used only once it is whole', async () => {
		const db = table();
		const p = startPicture(db, gm, { w: 12, h: 5, px: 16 });
		const map: FightMap = { ...blankMap(12, 5, 'Ford'), picture: p };
		await addTile(gm, p.id, 'fine', 0, 0, await plain(160, 80));
		await addTile(gm, p.id, 'coarse', 0, 0, await plain(48, 20, 'jpeg'));
		expect(await status(() => addMap(db, gm, map))).toBe(400);
		await addTile(gm, p.id, 'fine', 1, 0, await plain(32, 80));
		expect(isWhole(p)).toBe(true);
		expect(isWhole({ ...p, w: 11 })).toBe(false);
		expect(getMap(db, gm, addMap(db, gm, map)).map.picture).toEqual(p);
		// Sent twice, it stays what it was; and whatever came in, webp is what is kept.
		await addTile(gm, p.id, 'fine', 1, 0, new Uint8Array([1]));
		const kept = await sharp(wholeTile(gm, p.id, 'coarse', 0, 0)).metadata();
		expect(kept).toMatchObject({ format: 'webp', width: 48, height: 20 });
	});

	it('refuses what is no tile, and anybody but the GM', async () => {
		const db = table();
		const p = startPicture(db, gm, { w: 12, h: 5, px: 16 });
		const good = await plain(160, 80);
		for (const [want, work] of [
			[403, () => startPicture(db, will, { w: 12, h: 5, px: 16 })],
			[403, () => addTile(will, p.id, 'fine', 0, 0, good)],
			[403, () => wholeTile(will, p.id, 'fine', 0, 0)],
			[400, () => startPicture(db, gm, { w: 200, h: 200, px: 64 })],
			[400, () => startPicture(db, gm, { w: 12, h: 5, px: 16, id: 'x' })],
			[404, () => addTile(gm, p.id, 'fine', 2, 0, good)],
			[404, () => addTile(gm, '../forge', 'fine', 0, 0, good)],
			[404, () => wholeTile(gm, p.id, 'fine', 0, 0)],
			[413, () => addTile(gm, p.id, 'fine', 0, 0, new Uint8Array(500_001))],
			[400, () => addTile(gm, p.id, 'fine', 0, 0, new Uint8Array([60, 115, 118, 103]))]
		] as const)
			expect(await status(work)).toBe(want);
		for (const wrong of [await plain(161, 80), await plain(160, 80, 'png')])
			expect(await status(() => addTile(gm, p.id, 'fine', 0, 0, wrong))).toBe(400);
		expect(readdirSync(path.join(config.dataDir, 'pictures', p.id))).toEqual(['picture.json']);
	});

	it('goes a day after nothing uses it any more', async () => {
		const db = table();
		sweep(db, days(2));
		const [a, b] = [await red(db, 5, 5), await red(db, 5, 5)];
		const id = addMap(db, gm, { ...blankMap(5, 5, 'Barn'), picture: a });
		sweep(db, days(2));
		expect(folders()).toEqual([a.id]);
		expect(isWhole(b)).toBe(false);
		// Taken off a map long after it came, it can still be brought back.
		const long = new Date(days(-9));
		utimesSync(path.join(config.dataDir, 'pictures', a.id), long, long);
		saveMap(db, gm, id, 1, blankMap(5, 5, 'Barn'));
		sweep(db);
		saveMap(db, gm, id, 2, { ...blankMap(5, 5, 'Barn'), picture: a });
		// A fight has its copy of the map, also when the map is gone.
		const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
		const fight = createFight(db, gm, 'Ambush', [{ characterId: don, count: 1, side: 'heroes' }]);
		const act = (ask: FightRequest) =>
			actInFight(db, gm, fight, getFight(db, gm, fight).revision, ask);
		act({ type: 'map', id });
		deleteMap(db, gm, id);
		sweep(db, days(2));
		expect(isWhole(a)).toBe(true);
		act({ type: 'end' });
		deleteFight(db, gm, fight);
		sweep(db, days(2));
		expect(folders()).toEqual([]);
	});
});

describe('what players see of a picture', () => {
	it('has every hidden square covered before it is sent, and nothing else', async () => {
		const db = table();
		const p = await red(db, 45, 12);
		let map: FightMap = { ...blankMap(45, 12), picture: p };
		expect((await seenTile(map, 'fine', 0, 0)).data).toEqual(wholeTile(gm, p.id, 'fine', 0, 0));
		map = paintMap(map, [[41, 1, 2]], { hidden: true });
		map = paintMap(map, [[43, 1, 1]], { secret: true, hazard: 'Pit' });
		for (const [size, tx, px] of [
			['fine', 4, 16],
			['coarse', 1, 4]
		] as const) {
			const { data } = await seenTile(map, size, tx, 0);
			const row = await Promise.all([0, 1, 2, 3, 4].map((x) => squareOf(data, x, 1, px)));
			// What is secret shows: the GM is warned of it, and paints it hidden to cover it.
			expect(row).toEqual(['red', 'covered', 'covered', 'red', 'red']);
			expect(await squareOf(data, 1, 0, px)).toBe('red');
			expect(await squareOf(data, 1, 2, px)).toBe('red');
		}
		// Shown again, and hidden elsewhere.
		map = paintMap(map, [[41, 1, 2]], { hidden: null });
		map = paintMap(map, [[40, 0, 1]], { hidden: true });
		const { data } = await seenTile(map, 'fine', 4, 0);
		expect(await squareOf(data, 1, 1, 16)).toBe('red');
		expect(await squareOf(data, 0, 0, 16)).toBe('covered');
		// What was cut off the map is not sent either.
		const cut = await seenTile(resizeMap(map, 42, 12), 'fine', 4, 0);
		expect(await squareOf(cut.data, 2, 5, 16)).toBe('covered');
		expect(await status(() => seenTile(map, 'fine', 5, 0))).toBe(404);
		expect(await status(() => seenTile(blankMap(5, 5), 'fine', 0, 0))).toBe(404);
	});

	it('is nothing until the fight and its map are shown, and is by the fight as it is', async () => {
		const db = table();
		const p = await red(db, 8, 8);
		const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
		const id = createFight(db, gm, 'Ambush', [{ characterId: don, count: 1, side: 'heroes' }]);
		const act = (ask: FightRequest) => actInFight(db, gm, id, getFight(db, gm, id).revision, ask);
		act({ type: 'map', id: addMap(db, gm, { ...blankMap(8, 8, 'SECRET'), picture: p }) });
		expect(mapShownTo(db, will)).toBeUndefined();
		act({ type: 'mapseen', on: true });
		expect(mapShownTo(db, will)).toBeUndefined();
		act({ type: 'share', on: true });
		expect(mapShownTo(db, will)?.picture).toEqual(p);
		expect(await status(() => mapShownTo(db, will, id))).toBe(403);
		expect(mapShownTo(db, gm, id)?.picture).toEqual(p);
		act({ type: 'paint', runs: [[2, 2, 1]], paint: { hidden: true } });
		const { data } = await seenTile(mapShownTo(db, will)!, 'fine', 0, 0);
		expect(await squareOf(data, 2, 2, 16)).toBe('covered');
		const live = liveFight(db, will);
		expect(live.view!.map!.picture).toEqual(p);
		expect(JSON.stringify(live)).not.toContain('SECRET');
		act({ type: 'mapseen', on: false });
		expect(mapShownTo(db, will)).toBeUndefined();
	});
});
