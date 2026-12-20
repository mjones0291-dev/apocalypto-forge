import { describe, expect, it } from 'vitest';
import { formatTrait, halfDie, rankForAdvances } from './index.ts';

describe('ranks (SWADE p. 54)', () => {
	it.each([
		[0, 'Novice'],
		[3, 'Novice'],
		[4, 'Seasoned'],
		[8, 'Veteran'],
		[12, 'Heroic'],
		[16, 'Legendary'],
		[18, 'Legendary']
	])('%i Advances is %s', (n, rank) => {
		expect(rankForAdvances(n)).toBe(rank);
	});

	it('rejects negative Advances', () => {
		expect(() => rankForAdvances(-1)).toThrow(RangeError);
	});
});

describe('traits', () => {
	it('formats d12+1', () => {
		expect(formatTrait({ die: 12, bonus: 1 })).toBe('d12+1');
	});
	it('halves a die for Parry and Toughness', () => {
		expect(halfDie({ die: 8 })).toBe(4);
		expect(halfDie({ die: 12, bonus: 2 })).toBe(7);
	});
});
