import type { RankId } from '@sw-char/data';

/** A die type. Values above d12 are written d12+N (SWADE p. 13). */
export type Die = 4 | 6 | 8 | 10 | 12;
export const DICE: readonly Die[] = [4, 6, 8, 10, 12];

export interface Trait {
	die: Die;
	/** The +N on a d12+N trait. */
	bonus?: number;
}

export function formatTrait(t: Trait): string {
	const b = t.bonus ?? 0;
	return b > 0 ? `d${t.die}+${b}` : b < 0 ? `d${t.die}−${-b}` : `d${t.die}`;
}

/** Raise (or lower) a trait n die types; past d12 each step is +1 (SWADE p. 13). */
export function stepTrait(t: Trait, n: number): Trait {
	let die: Die = t.die;
	let bonus = t.bonus ?? 0;
	for (let i = 0; i < n; i++) {
		if (die < 12) die = (die + 2) as Die;
		else bonus++;
	}
	for (let i = 0; i > n; i--) {
		if (bonus > 0) bonus--;
		else if (die > 4) die = (die - 2) as Die;
	}
	return bonus ? { die, bonus } : { die };
}

/** Positive when a is the higher trait. */
export function compareTraits(a: Trait, b: Trait): number {
	return a.die - b.die || (a.bonus ?? 0) - (b.bonus ?? 0);
}

/** Half a die type, as Parry and Toughness use it (d6 → 3; d12+2 → 7). */
export function halfDie(t: Trait): number {
	return t.die / 2 + Math.floor((t.bonus ?? 0) / 2);
}

/** Die types above d4: an attribute at d8 has had 2 steps bought. */
export function stepsAboveD4(die: Die): number {
	return (die - 4) / 2;
}

export const RANKS: readonly RankId[] = ['novice', 'seasoned', 'veteran', 'heroic', 'legendary'];
export const RANK_NAMES: Record<RankId, string> = {
	novice: 'Novice',
	seasoned: 'Seasoned',
	veteran: 'Veteran',
	heroic: 'Heroic',
	legendary: 'Legendary'
};

/** Rank for a number of Advances taken (SWADE p. 55): 0–3 Novice … 16+ Legendary. */
export function rankForAdvances(advances: number): RankId {
	if (!Number.isInteger(advances) || advances < 0) {
		throw new RangeError(`advances must be a non-negative integer, got ${advances}`);
	}
	return RANKS[Math.min(Math.floor(advances / 4), 4)]!;
}

export function rankIndex(r: RankId): number {
	return RANKS.indexOf(r);
}
