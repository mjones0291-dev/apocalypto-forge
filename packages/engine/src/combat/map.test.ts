import { describe, expect, it } from 'vitest';
import { apply, type Ask, type Step } from './fight.ts';
import {
	blankMap,
	distance,
	FightMap,
	groundAt,
	groundText,
	maskKey,
	paintMap,
	picturesSecret,
	resizeMap,
	Runs,
	Paint,
	seenMap,
	squaresOf,
	tileMask,
	tileOf,
	tilesOf
} from './map.ts';
import { emptyFight, type Fight } from './table.ts';
import { extra, joins, Table } from './test-table.ts';
import { playerView, replayWatched } from './watch.ts';

describe('a map', () => {
	it('is as large as was asked, bare, and small to save', () => {
		const m = blankMap(200, 200, ' The ford ');
		expect(FightMap.parse(m)).toEqual(m);
		expect(m).toMatchObject({ name: 'The ford', w: 200, h: 200, yards: 2, ground: [{}] });
		expect(JSON.stringify(m).length).toBeLessThan(2500);
		for (const [w, h] of [
			[0, 5],
			[5, 201],
			[2.5, 5]
		] as const)
			expect(() => blankMap(w, h)).toThrow('squares each way');
	});

	it('keeps what is on a square when something else is painted over it', () => {
		let m = blankMap(10, 4);
		m = paintMap(m, [[2, 1, 4]], { cover: -4, hardness: 8 });
		m = paintMap(m, [[4, 1, 4]], { light: -4 });
		expect(groundAt(m, 3, 1)).toEqual({ cover: -4, hardness: 8 });
		expect(groundAt(m, 5, 1)).toEqual({ cover: -4, hardness: 8, light: -4 });
		expect(groundAt(m, 7, 1)).toEqual({ light: -4 });
		expect(groundAt(m, 8, 1)).toEqual({});
		expect(groundAt(m, 3, 2)).toEqual({});
		expect(m.rows[1]).toBe('0*2,1*2,2*2,3*2,0*2');
		// Cover taken off takes its Hardness along, and the light stays.
		m = paintMap(m, [[0, 1, 10]], { cover: null });
		expect(m.ground).toEqual([{}, { light: -4 }]);
		// In one stroke, bare ground and something new on it.
		m = paintMap(m, [[0, 1, 10]], { clear: true, difficult: true });
		expect(m.rows[1]).toBe('1*10');
		expect(m.ground).toEqual([{}, { difficult: true }]);
		expect(paintMap(m, [[0, 1, 10]], { clear: true })).toEqual(blankMap(10, 4));
	});

	it('leaves out what a stroke has off the map, and paints a square once', () => {
		const m = paintMap(
			blankMap(5, 2),
			[
				[3, 0, 100],
				[3, 0, 1],
				[0, 7, 2]
			],
			{ impassable: true }
		);
		expect(m.rows).toEqual(['0*3,1*2', '0*5']);
		expect([...squaresOf(m)]).toEqual([0, 0, 0, 1, 1, 0, 0, 0, 0, 0]);
	});

	it('grows and shrinks at the right and the bottom', () => {
		const m = paintMap(blankMap(6, 2), [[4, 0, 2]], { opaque: true });
		expect(resizeMap(m, 8, 3).rows).toEqual(['0*4,1*2,0*2', '0*8', '0*8']);
		expect(resizeMap(m, 5, 1).rows).toEqual(['0*4,1']);
		expect(resizeMap(m, 4, 2)).toEqual(blankMap(4, 2));
	});

	it('takes only what makes sense from a browser', () => {
		const ok = paintMap(blankMap(6, 2), [[4, 0, 2]], { hazard: 'Fire, 2d4' });
		expect(FightMap.safeParse(ok).success).toBe(true);
		for (const wrong of [
			{ ...ok, rows: ['0*6'] },
			{ ...ok, rows: ['0*6', '0*5'] },
			{ ...ok, rows: ['0*6', '7*6'] },
			{ ...ok, rows: ['0*6', '0*6,1*0'] },
			{ ...ok, rows: ['0*6', 'x'] },
			{ ...ok, ground: [{ difficult: true }, {}] },
			{ ...ok, ground: [{}, { cover: -3 }] },
			{ ...ok, w: 201 },
			{ ...ok, more: 1 }
		])
			expect(FightMap.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
		expect(Paint.safeParse({ cover: null, clear: true, height: -3 }).success).toBe(true);
		expect(Paint.safeParse({ height: 0 }).success).toBe(false);
		expect(Paint.safeParse({ colour: 'red' }).success).toBe(false);
		expect(Runs.safeParse([[0, 0, 0]]).success).toBe(false);
	});

	it('measures with every second diagonal as two, between the nearest squares', () => {
		const from = { x: 0, y: 0 };
		expect([1, 2, 3, 4, 5].map((n) => distance(from, { x: n, y: n }))).toEqual([1, 3, 4, 6, 7]);
		expect(distance(from, { x: 5, y: 2 })).toBe(6);
		expect(distance({ x: 5, y: 2 }, from)).toBe(6);
		expect(distance(from, from)).toBe(0);
		expect(distance({ x: 0, y: 0, size: 3 }, { x: 3, y: 1 })).toBe(1);
		expect(distance({ x: 3, y: 1 }, { x: 0, y: 0, size: 3 })).toBe(1);
	});

	it('says what a square is', () => {
		expect(
			groundText({ cover: -6, hardness: 10, opaque: true, height: -2, light: 0, note: 'Trap' })
		).toEqual([
			'Heavy cover, −6, Hardness 10',
			'Blocks sight',
			'Normal light',
			'2″ down',
			'Note: Trap'
		]);
	});

	it('tells players nothing of where something is kept from them', () => {
		let m = blankMap(12, 3, 'GM NAME');
		m = paintMap(m, [[2, 0, 3]], { secret: true, hazard: 'Mines' });
		m = paintMap(m, [[6, 0, 2]], { note: 'GM NOTE' });
		m = paintMap(m, [[0, 1, 6]], { hidden: true });
		m = paintMap(m, [[2, 1, 2]], { cover: -4 });
		m = paintMap(m, [[8, 2, 2]], { difficult: true, note: 'GM NOTE' });
		// Not even a seam in the row where the mines are.
		expect(seenMap(m)).toEqual({
			w: 12,
			h: 3,
			yards: 2,
			ground: [{}, { hidden: true }, { difficult: true }],
			rows: ['0*12', '1*6,0*6', '0*8,2*2,0*2']
		});
	});
});

describe('a map in a fight', () => {
	function table() {
		const t = new Table(joins('Don'), joins('Regular', {}, extra, { count: 4 }));
		return {
			now: () => t.fight,
			ask: (a: Ask) => t.do(a),
			id: (name: string) => t.id(name),
			view: () => playerView(replayWatched(t.steps), new Set(['Don']))
		};
	}

	it('is laid out, painted and put away, and an older fight has none', () => {
		const { ask, now, id } = table();
		expect(now().map).toBeUndefined();
		expect(() => ask({ type: 'paint', runs: [[0, 0, 1]], paint: { difficult: true } })).toThrow(
			'no map'
		);
		ask({ type: 'map', map: blankMap(10, 10, 'Barn') });
		ask({ type: 'paint', runs: [[0, 0, 2]], paint: { difficult: true } });
		expect(groundAt(now().map!, 1, 0)).toEqual({ difficult: true });
		expect(() => ask({ type: 'paint', runs: [[0, 0, 2]], paint: { difficult: true } })).toThrow(
			'Nothing changed'
		);
		ask({ type: 'place', ids: [id('Don')], at: { x: 3, y: 3 } });
		ask({ type: 'mapseen', on: true });
		// Another map starts unseen, with nobody on it.
		const f = ask({ type: 'map', map: blankMap(5, 5) });
		expect(f.mapShown).toBeUndefined();
		expect(f.combatants.some((c) => c.at)).toBe(false);
		expect(ask({ type: 'map', map: null }).map).toBeUndefined();
	});

	it('moves one, keeping how large it is, and never off the map', () => {
		const { ask, id, now } = table();
		ask({ type: 'map', map: blankMap(10, 10) });
		const don = id('Don');
		const at = () => now().combatants.find((c) => c.id === don)!.at;
		ask({ type: 'place', ids: [don], at: { x: 3, y: 3, size: 2 } });
		ask({ type: 'place', ids: [don], at: { x: 8, y: 8 } });
		expect(at()).toEqual({ x: 8, y: 8, size: 2 });
		expect(() => ask({ type: 'place', ids: [don], at: { x: 9, y: 8 } })).toThrow('off the map');
		ask({ type: 'place', ids: [don], at: { x: 9, y: 8, size: 1 } });
		expect(at()).toEqual({ x: 9, y: 8 });
		ask({ type: 'unplace', ids: [don] });
		expect(at()).toBeUndefined();
	});

	it('puts a group down on free squares about the one picked', () => {
		const { ask, id, now } = table();
		const wall = paintMap(blankMap(4, 2), [[0, 0, 2]], { impassable: true });
		ask({ type: 'map', map: wall });
		ask({ type: 'place', ids: [id('Don')], at: { x: 0, y: 1 } });
		const all = ['Regular 1', 'Regular 2', 'Regular 3', 'Regular 4'].map(id);
		ask({ type: 'place', ids: all, at: { x: 1, y: 1 } });
		const spots = now().combatants.flatMap((c) => (c.at ? [`${c.at.x},${c.at.y}`] : []));
		expect(new Set(spots).size).toBe(5);
		expect(spots).not.toContain('0,0');
		expect(spots).not.toContain('1,0');
		ask({ type: 'map', map: blankMap(1, 2) });
		expect(() => ask({ type: 'place', ids: all, at: { x: 0, y: 0 } })).toThrow('no room');
	});

	it('leaves the roll on the table alone', () => {
		const { ask, id, now } = table();
		ask({ type: 'map', map: blankMap(4, 4) });
		const matter = { kind: 'check' } as unknown as Fight['matter'];
		const f: Fight = { ...now(), matter };
		const step: Step = { type: 'place', who: [{ id: id('Don'), at: { x: 1, y: 1 } }], text: '' };
		expect(apply(f, step).matter).toBe(matter);
	});

	it('is shown to players when the GM says so, with whom they can see', () => {
		const { ask, id, view } = table();
		ask({ type: 'map', map: blankMap(8, 1, 'SECRET') });
		ask({ type: 'place', ids: [id('Don')], at: { x: 0, y: 0 } });
		ask({ type: 'place', ids: [id('Regular 1')], at: { x: 4, y: 0 } });
		ask({ type: 'place', ids: [id('Regular 2')], at: { x: 6, y: 0 } });
		expect(view().map).toBeUndefined();
		ask({ type: 'mapseen', on: true });
		expect(view().map!.tokens).toEqual([{ id: id('Don'), x: 0, y: 0 }]);
		ask({ type: 'show', who: [{ ids: [id('Regular 1'), id('Regular 2')] }] });
		expect(view().map!.tokens).toHaveLength(3);
		// On ground that is hidden from them nobody is seen, but for their own.
		ask({ type: 'paint', runs: [[0, 0, 5]], paint: { hidden: true } });
		expect(view().map!.tokens.map((t) => t.id)).toEqual([id('Don'), id('Regular 2')]);
		expect(JSON.stringify(view())).not.toContain('SECRET');
	});

	it('changes nothing a player sees while it is hidden from them', () => {
		const { ask, id, view } = table();
		ask({ type: 'map', map: blankMap(8, 1) });
		ask({ type: 'mapseen', on: true });
		const before = JSON.stringify(view());
		ask({ type: 'place', ids: [id('Regular 1')], at: { x: 4, y: 0 } });
		ask({ type: 'paint', runs: [[2, 0, 2]], paint: { secret: true, hazard: 'Mines' } });
		ask({ type: 'paint', runs: [[2, 0, 3]], paint: { note: 'Here' } });
		expect(JSON.stringify(view())).toBe(before);
	});

	it('is not there at all in a fight without one', () => {
		expect('map' in emptyFight()).toBe(false);
		expect(table().view().map).toBeUndefined();
	});
});

describe('a picture under a map', () => {
	const picture = { id: 'f3c7b2de-6a0f-4c0f-9d53-0a2b6a1c9e77', w: 45, h: 12, px: 40 };
	const m = { ...blankMap(45, 12), picture };

	it('is kept through painting and resizing, and only a real one is taken', () => {
		expect(FightMap.parse(m)).toEqual(m);
		expect(resizeMap(paintMap(m, [[0, 0, 3]], { cover: -2 }), 50, 9).picture).toEqual(picture);
		for (const wrong of [{ id: '../forge' }, { px: 30 }, { px: 128 }, { w: 201 }, { more: 1 }])
			expect(FightMap.safeParse({ ...m, picture: { ...picture, ...wrong } }).success).toBe(false);
	});

	it('is in tiles of two sizes, the last ones smaller', () => {
		const all = tilesOf(picture);
		expect(all.filter((t) => t.size === 'fine')).toHaveLength(5 * 2);
		expect(all.filter((t) => t.size === 'coarse')).toHaveLength(2);
		expect(all.every((t) => tileOf(picture, t.size, t.x, t.y))).toBe(true);
		expect(tileOf(picture, 'fine', 4, 1)).toEqual({ x: 40, y: 10, w: 5, h: 2 });
		expect(tileOf(picture, 'coarse', 1, 0)).toEqual({ x: 40, y: 0, w: 5, h: 12 });
		for (const [x, y] of [
			[5, 0],
			[0, 2],
			[-1, 0],
			[0.5, 0],
			[NaN, 0]
		] as const)
			expect(tileOf(picture, 'fine', x, y)).toBeUndefined();
	});

	it('is covered where players do not see, the same by their map as by the GM\u2019s', () => {
		const hid = paintMap(m, [[41, 10, 2]], { hidden: true });
		const at = tileOf(picture, 'fine', 4, 1)!;
		const mask = tileMask(hid, squaresOf(hid), at);
		expect(mask).toBe('0110000000');
		const seen = seenMap(hid);
		expect(tileMask(seen, squaresOf(seen), at)).toBe(mask);
		expect(seen.picture).toEqual(picture);
		// What was cut off the map is covered too.
		const cut = resizeMap(m, 43, 11);
		expect(tileMask(cut, squaresOf(cut), at)).toBe('0001111111');
		expect(maskKey('0000')).toBe('0');
		expect(new Set(['1000', '0100', '1100', '0000'].map(maskKey)).size).toBe(4);
	});

	it('may show what is secret, which the GM is warned of', () => {
		expect(picturesSecret(m)).toBe(false);
		const trap = paintMap(m, [[3, 3, 1]], { secret: true, hazard: 'Pit' });
		expect(picturesSecret(trap)).toBe(true);
		expect(picturesSecret(paintMap(trap, [[3, 3, 1]], { hidden: true }))).toBe(false);
		expect(picturesSecret({ ...trap, picture: undefined })).toBe(false);
	});
});
