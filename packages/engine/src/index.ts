/**
 * Apocalypto rules engine. Pure functions only: no I/O, so it runs in the browser and on
 * the server alike. Milestone 1 holds the core value types; milestone 3 adds validation.
 */

/** A die type. Values above d12 are written d12+N (SWADE p. 13). */
export type Die = 4 | 6 | 8 | 10 | 12;

export interface Trait {
	die: Die;
	/** The +N on a d12+N trait. */
	bonus?: number;
}

export function formatTrait(t: Trait): string {
	return t.bonus ? `d${t.die}+${t.bonus}` : `d${t.die}`;
}

export const RANKS = ['Novice', 'Seasoned', 'Veteran', 'Heroic', 'Legendary'] as const;
export type Rank = (typeof RANKS)[number];

/** Rank for a number of Advances taken (SWADE p. 54): 0–3 Novice … 16+ Legendary. */
export function rankForAdvances(advances: number): Rank {
	if (!Number.isInteger(advances) || advances < 0) {
		throw new RangeError(`advances must be a non-negative integer, got ${advances}`);
	}
	return RANKS[Math.min(Math.floor(advances / 4), 4)]!;
}

/** Half a die type, as Parry and Toughness use it (d6 → 3). */
export function halfDie(t: Trait): number {
	return t.die / 2 + Math.floor((t.bonus ?? 0) / 2);
}
