/**
 * Worn armor and its layers (SWADE p. 65; Section 7). Two layers count at any one place: the
 * heavier in full, and half of the other, which makes the heavier harder to wear.
 */
import type { ArmorRef, CharacterDoc } from './character.ts';
import type { Rules } from './rules.ts';

export type Layer = 'base' | 'top';
type Worn = CharacterDoc['worn'];

export interface ArmorPiece {
	name: string;
	armor: number;
	covers: string[];
	parry?: number;
	/** Absent on a character saved before layers were chosen. */
	layer?: Layer;
}

export function armorPiece(ref: ArmorRef, rules: Rules): ArmorPiece | undefined {
	if (typeof ref !== 'string') return { name: ref.name, armor: ref.armor, covers: ref.covers };
	const a = rules.get('armor', ref);
	return a && { name: a.name, armor: a.armor, covers: a.covers, parry: a.parry };
}

/** What names a worn piece among the others, as `worn.top` has it. */
export const armorKey = (ref: ArmorRef): string => (typeof ref === 'string' ? ref : ref.name);

/** Pieces that are part of another one worn: the vest that holds the plates. */
export function partOfAnother(worn: Worn, rules: Rules): Set<string> {
	return new Set(
		worn.armor.flatMap((r) =>
			typeof r === 'string' ? (rules.get('armor', r)?.includes ?? []) : []
		)
	);
}

/** Everything worn that is a layer of its own, with the layer chosen for it. */
export function wornPieces(worn: Worn, rules: Rules): { ref: ArmorRef; piece: ArmorPiece }[] {
	const parts = partOfAnother(worn, rules);
	return worn.armor.flatMap((ref) => {
		const piece = armorPiece(ref, rules);
		const key = armorKey(ref);
		if (!piece || (typeof ref === 'string' && parts.has(ref))) return [];
		const layer: Layer | undefined = worn.top && (worn.top.includes(key) ? 'top' : 'base');
		return [{ ref, piece: { ...piece, ...(layer ? { layer } : {}) } }];
	});
}

/**
 * The layers that count at one place, heavier first, and what each adds. With no layers chosen
 * they are the best two; otherwise the best of each.
 */
export function stack<T extends { armor: number; layer?: Layer }>(
	pieces: readonly T[]
): { piece: T; adds: number }[] {
	const sorted = [...pieces].sort((a, b) => b.armor - a.armor);
	const first = sorted[0];
	if (!first) return [];
	const next = sorted.slice(1).find((p) => !first.layer || p.layer !== first.layer);
	return [
		{ piece: first, adds: first.armor },
		...(next ? [{ piece: next, adds: Math.floor(next.armor / 2) }] : [])
	];
}

export const stacked = (pieces: readonly { armor: number; layer?: Layer }[]): number =>
	stack(pieces).reduce((n, l) => n + l.adds, 0);

export const at = <T extends { covers: readonly string[] }>(place: string, pieces: readonly T[]) =>
	pieces.filter((p) => p.covers.includes(place));

/** The torso layers that add something, best first. */
export const torsoLayers = (pieces: ArmorPiece[]): { piece: ArmorPiece; adds: number }[] =>
	stack(at('torso', pieces)).filter((l) => l.adds > 0);

/** Torso armor, which is what Toughness counts. */
export const torsoArmor = (pieces: ArmorPiece[]): number => stacked(at('torso', pieces));

/**
 * The top layer for a character with none chosen: over any piece it overlaps, the heavier goes on
 * top, as plates go over a jacket.
 */
export function usualTop(worn: Worn, rules: Rules): string[] {
	if (worn.top) return worn.top;
	const pieces = wornPieces(worn, rules);
	return pieces
		.filter(({ piece: p }, i) =>
			pieces.some(
				({ piece: q }, j) =>
					i !== j &&
					q.covers.some((c) => p.covers.includes(c)) &&
					(p.armor > q.armor || (p.armor === q.armor && i > j))
			)
		)
		.map(({ ref }) => armorKey(ref));
}
