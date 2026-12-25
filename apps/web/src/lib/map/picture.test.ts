import { MAX_PIXELS } from '@sw-char/engine';
import { describe, expect, it } from 'vitest';
import { detail, mapFor, tilesIn } from './picture.ts';

const lie = (across: number, down: number, x = 0, y = 0) => ({ across, down, x, y });

describe('a picture laid on squares', () => {
	it('makes a map that takes it in, without a sliver at the edge', () => {
		expect(mapFor(lie(30, 20))).toEqual({ w: 30, h: 20 });
		expect(mapFor(lie(30.05, 20.5))).toEqual({ w: 30, h: 21 });
		expect(mapFor(lie(30, 20, 0.5, -0.5))).toEqual({ w: 31, h: 20 });
		expect(mapFor(lie(30, 20, -1, -2))).toEqual({ w: 29, h: 18 });
		for (const wrong of [lie(0, 5), lie(NaN, 5), lie(201, 5), lie(5, 5, -5), lie(200, 5, 1)])
			expect(mapFor(wrong)).toBeUndefined();
	});

	it('is kept in as much detail as it has and there is room for', () => {
		expect(detail(lie(30, 20), 2100, 1400, { w: 30, h: 20 })).toBe(64);
		expect(detail(lie(30, 20), 1500, 1000, { w: 30, h: 20 })).toBe(48);
		expect(detail(lie(30, 20), 90, 60, { w: 30, h: 20 })).toBe(8);
		const most = detail(lie(200, 200), 14000, 14000, { w: 200, h: 200 });
		expect(most).toBe(40);
		expect(200 * 200 * most ** 2).toBeLessThanOrEqual(MAX_PIXELS);
	});

	it('is asked for only where it is looked at', () => {
		const p = { id: 'x', w: 45, h: 12, px: 40 };
		expect(tilesIn(p, 'fine', 38, 0, 60, 9)).toEqual([
			{ x: 3, y: 0 },
			{ x: 4, y: 0 }
		]);
		expect(tilesIn(p, 'coarse', 0, 0, 60, 60)).toHaveLength(2);
		expect(tilesIn(p, 'fine', 45, 12, 60, 60)).toEqual([]);
	});
});
