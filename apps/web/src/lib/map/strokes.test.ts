import { blankMap, paintMap, squaresOf } from '@sw-char/engine';
import { describe, expect, it } from 'vitest';
import { initials } from './draw.ts';
import { boxed, brushed, filled, runsOf } from './strokes.ts';

const m = { w: 6, h: 4 };
const all = (some: number[]) => runsOf(m, some);

describe('strokes on a map', () => {
	it('leave no gap where the pointer went fast, and stay on the map', () => {
		expect(all(brushed(m, { x: 0, y: 0 }, { x: 3, y: 3 }, 1))).toEqual([
			[0, 0, 1],
			[1, 1, 1],
			[2, 2, 1],
			[3, 3, 1]
		]);
		expect(all(brushed(m, { x: 0, y: 0 }, { x: 0, y: 0 }, 3))).toEqual([
			[0, 0, 2],
			[0, 1, 2]
		]);
		expect(all(brushed(m, { x: 5, y: 3 }, { x: 5, y: 3 }, 5))).toEqual([
			[3, 1, 3],
			[3, 2, 3],
			[3, 3, 3]
		]);
	});
	it('make a box from any corner', () => {
		const box = [
			[1, 1, 3],
			[1, 2, 3]
		];
		expect(all(boxed(m, { x: 1, y: 1 }, { x: 3, y: 2 }))).toEqual(box);
		expect(all(boxed(m, { x: 3, y: 2 }, { x: 1, y: 1 }))).toEqual(box);
	});
	it('fill a room and stop at its walls, not going round by the edge', () => {
		const walls = paintMap(
			blankMap(6, 4),
			[
				[2, 0, 1],
				[2, 1, 1],
				[2, 2, 1],
				[2, 3, 1]
			],
			{
				impassable: true
			}
		);
		const squares = squaresOf(walls);
		expect(all(filled(m, squares, { x: 0, y: 0 })).map((r) => r[2])).toEqual([2, 2, 2, 2]);
		expect(all(filled(m, squares, { x: 5, y: 3 })).map((r) => r[2])).toEqual([3, 3, 3, 3]);
		expect(filled(m, squares, { x: 2, y: 0 })).toHaveLength(4);
	});
});

it('writes a token short enough to read', () => {
	expect(
		['Don Wulf', 'Covenant Regular 12', 'Foe 3', 'Sven Gheit-Martel', '7'].map(initials)
	).toEqual(['DW', 'CR12', 'F3', 'SGM', '7']);
});
