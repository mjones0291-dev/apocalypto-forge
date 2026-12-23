/**
 * Dice (SWADE pp. 88–89). Whoever calls gives the dice: the server rolls them, a test sets them,
 * and a result typed in takes the same path as a rolled one.
 */
import type { Trait } from '../dice.ts';
import { FightError } from './table.ts';

/** One throw of a die with this many sides. */
export type Roller = (sides: number) => number;

/** Every face a die showed: [6, 3] is a d6 that Aced for 9. */
export type Faces = number[];
export const sum = (n: readonly number[]) => n.reduce((a, b) => a + b, 0);

/** Something added to a roll, and why. */
export interface Plus {
	value: number;
	reason: string;
}
export const plusses = (list: readonly Plus[]) => sum(list.map((p) => p.value));

export interface TraitRoll {
	die: Trait;
	dice: Faces[];
	/** Its Wild Die, and how many sides it has; an Extra has none. */
	wild?: Faces;
	wildSides?: number;
	/** The d6 that says whether an Extra's lone 1 is a Critical Failure. */
	confirm?: number;
	crit: boolean;
}

/** What was rolled by hand: the total each die came to, Aces and all. Null leaves it to the app. */
export interface TypedRoll {
	dice?: (number | null)[];
	wild?: number | null;
}

/** Roll a die, and again for as long as it Aces. */
export function ace(sides: number, roll: Roller): Faces {
	const out: Faces = [];
	do out.push(roll(sides));
	while (out.at(-1) === sides && out.length < 50);
	return out;
}

/** A die rolled by hand. Its highest face Aces, so no total stops on one. */
function byHand(total: number, sides: number): Faces {
	if (!Number.isInteger(total) || total < 1 || total > 500)
		throw new FightError('Type what each die came to, as a whole number.');
	if (total % sides === 0)
		throw new FightError(
			`${total} on a d${sides} Aces: roll it again, add that, and type the total.`
		);
	const aces = Math.floor(total / sides);
	return [...Array.from({ length: aces }, () => sides), total % sides];
}
export const dieRoll = (sides: number, roll: Roller, typed?: number | null): Faces =>
	typed === undefined || typed === null ? ace(sides, roll) : byHand(typed, sides);

/** A Trait roll of one die or several, with the one Wild Die a Wild Card adds (SWADE p. 88). */
export function rollTrait(
	die: Trait,
	count: number,
	wildSides: number,
	roll: Roller,
	typed: TypedRoll = {}
): TraitRoll {
	const dice = Array.from({ length: count }, (_, i) => dieRoll(die.die, roll, typed.dice?.[i]));
	const wild = wildSides ? dieRoll(wildSides, roll, typed.wild) : undefined;
	const all = wild ? [...dice, wild] : dice;
	const ones = all.filter((f) => f[0] === 1).length;
	// More than half of them 1s, a Wild Card's Wild Die among them (SWADE p. 88).
	const bad = ones * 2 > all.length && (!wild || wild[0] === 1);
	// An Extra's one die has to be confirmed.
	const confirm = bad && !wild && count === 1 ? roll(6) : undefined;
	return {
		die,
		dice,
		...(wild ? { wild, wildSides } : {}),
		...(confirm === undefined ? {} : { confirm }),
		crit: bad && (confirm === undefined || confirm === 1)
	};
}

/** Raises over a target number; below 0 is a failure. */
export const raisesOver = (total: number, tn: number) => Math.floor((total - tn) / 4);

/** The best single result: the higher of the Trait die and the Wild Die, and the +N of a d12+N. */
export const bestOf = (r: TraitRoll) =>
	Math.max(...r.dice.map(sum), r.wild ? sum(r.wild) : -Infinity) + (r.die.bonus ?? 0);

/**
 * What each die of an attack comes to. The Wild Die stands in for the die it helps most: one that
 * would turn a miss into a hit, or a hit into a raise (SWADE p. 88). `need` is each die's target
 * number less its own modifiers.
 */
export function assign(r: TraitRoll, need: readonly number[]): number[] {
	const bonus = r.die.bonus ?? 0;
	const own = r.dice.map((f) => sum(f) + bonus);
	if (!r.wild) return own;
	const wild = sum(r.wild) + bonus;
	const worth = (total: number, tn: number) => Math.max(-1, Math.min(1, raisesOver(total, tn)));
	let best = -1;
	let gain = 0;
	own.forEach((total, i) => {
		// A die aimed at nobody has no target number.
		if (!Number.isFinite(need[i] ?? NaN)) return;
		const more = worth(wild, need[i]!) - worth(total, need[i]!);
		// Where it changes nothing, a higher number still counts against a later reroll.
		const score = more * 1000 + (wild - total);
		if (more >= 0 && wild > total && score > gain) [best, gain] = [i, score];
	});
	return own.map((total, i) => (i === best ? wild : total));
}

// ---- damage ---------------------------------------------------------------------

export type Template = 'SBT' | 'MBT' | 'LBT' | 'Cone';
export interface DamageDice {
	dice: number[];
	flat: number;
	template?: Template;
}

/** "2d8+1", "d8+d6+2", "3d6 MBT": the sides of each die, and what is added. */
export function readDamage(text: string): DamageDice {
	const t = text.replace(/[−–]/g, '-').trim();
	const template = /\b(SBT|MBT|LBT|Cone)\b/.exec(t)?.[1] as Template | undefined;
	const dice: number[] = [];
	let flat = 0;
	for (const m of t
		.replace(/\b(?:[SML]BT|Cone)\b/, '')
		.matchAll(/([+-]?)(\d*)d(\d+)|([+-]?\d+)/g)) {
		if (m[3]) for (let i = 0; i < Number(m[2] || 1); i++) dice.push(Number(m[3]));
		else flat += Number(m[4]);
	}
	return { dice, flat, ...(template ? { template } : {}) };
}

export const diceText = (dice: readonly number[]): string => {
	const count = new Map<number, number>();
	for (const d of dice) count.set(d, (count.get(d) ?? 0) + 1);
	return [...count].map(([d, n]) => `${n > 1 ? n : ''}d${d}`).join('+');
};
export const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
/** "+2 for the Joker, −4 for the range". */
export const plusText = (list: readonly Plus[]) =>
	list.map((p) => `${signed(p.value)} ${p.reason}`).join(', ');
