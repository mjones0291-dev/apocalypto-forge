/**
 * What a character carries and wears, and what it costs them: the load against what their Strength
 * can bear (SWADE p. 67), and the Minimum Strength of armor (SWADE p. 66). Gear is free text, so a
 * weight is found by the names in an entry, as weapons are, unless the entry's weight is stated.
 */
import { armorKey, at, partOfAnother, stack, wornPieces } from './armor.ts';
import type { ArmorRef, CharacterDoc } from './character.ts';
import type { Derived } from './derive.ts';
import { stepsAboveD4, type Die, type Trait } from './dice.ts';
import { ammoOf, roundsIn } from './combat/rounds.ts';
import type { Rules } from './rules.ts';
import type { Mods } from './state.ts';
import { weaponsIn, weaponsNamed } from './weapons.ts';

export interface BurdenItem {
	name: string;
	/** In pounds, all of the entry; absent where nothing gives it. */
	weight?: number;
	/** Why it is no load: it is left somewhere, carries itself, has power, or is counted as worn. */
	free?: 'left' | 'mount' | 'powered' | 'worn';
	/** Something in the entry has no listed weight, so it is more than this. */
	partly?: boolean;
	/** The weight is the player's figure. */
	stated?: boolean;
}

export type LoadLevel = 'light' | 'encumbered' | 'heavy' | 'over';

export interface Burden {
	/** Everything worn, then the gear list in its order. */
	worn: BurdenItem[];
	gear: BurdenItem[];
	carried: number;
	limit: number;
	level: LoadLevel;
	/** Entries that are carried and have no known weight. */
	unknown: number;
	/** The Strength that armor is measured against, with what the Edges and powered armor add. */
	bears: string;
	/** What each piece of armor and the shield asks for: a die type over its listing if `layered`. */
	needs: { name: string; minStr: string; layered?: boolean }[];
	/** Armor and shields too heavy for the wearer, and by how many die types. */
	weak: { name: string; minStr: string; short: number }[];
	/** Die types short in all: −1 each to Pace, Agility and the skills linked to it. */
	short: number;
}

// ---- the weight of a gear entry ----------------------------------------------------------

const WORDS = [
	...['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'],
	...['twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'],
	'twenty'
];
/** "3 × Blanket", "six bird drones", "three days' rations": how many of the thing there are. */
function quantity(entry: string): number {
	const m = /^\s*(\d+|[a-z]+)\b(?!\s*-)(\s*[×x]\s)?/i.exec(entry);
	if (!m) return 1;
	const digits = /^\d/.test(m[1]!);
	// "12 gauge" and "1911" are names; "12 × " and "12 candles" are counts.
	if (digits && !m[2] && (Number(m[1]) > 200 || /^\s*\d+\s*(?:mm|gauge|ga)\b/i.test(entry)))
		return 1;
	return digits ? Math.max(1, Number(m[1])) : Math.max(1, WORDS.indexOf(m[1]!.toLowerCase()) + 1);
}

/** Pounds a round: SWADE p. 69, which goes by caliber. A charge is powder and shot. */
function roundWeight(unit: string, text: string): number | undefined {
	if (/^(?:arrow|bolt)/i.test(unit)) return 1 / 5;
	if (/^shot/i.test(unit)) return 0.5 / 10;
	if (/^(?:shell|slug)/i.test(unit) || /gauge/i.test(text)) return 1.5 / 25;
	// The caliber, and not the count before it.
	const caliber = text.replace(/\d+(?: silver)? (?:round|shot)s?\b/gi, '');
	const m = /(?<![\d.])\d*\.?\d+/.exec(caliber);
	if (!m) return undefined;
	// In inches, or in millimeters: no bore here is an inch.
	const inches = Number(m[0]) >= 1 ? Number(m[0]) / 25.4 : Number(m[0]);
	return inches >= 0.5 ? 15 / 50 : inches >= 0.35 ? 2 / 50 : 1 / 50;
}

const flat = (s: string) =>
	s
		.toLowerCase()
		.replace(/[‘’]/g, "'")
		.replace(/[‐‑–—]/g, '-');
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface Named {
	kind: 'gear' | 'armor';
	id: string;
	weight?: number;
	carried: boolean;
	powered: boolean;
	name: string;
	re: RegExp;
}
const index = new WeakMap<Rules, Named[]>();
/** Every name and alias of gear and armor, longest first, so a rifle scope is not a scope as well. */
function names(rules: Rules): Named[] {
	let list = index.get(rules);
	if (!list) {
		list = [...rules.all('gear'), ...rules.all('armor')]
			.flatMap((x) =>
				[x.name, ...(x.aliases ?? [])].map((n) => ({
					name: flat(n),
					kind: x.kind,
					id: x.id,
					weight: x.weight,
					carried: x.kind !== 'gear' || x.carried !== false,
					powered: x.kind === 'armor' && x.powered === true,
					re: new RegExp(`(?<![\\w-])${escape(flat(n))}s?(?![\\w-])`)
				}))
			)
			.sort((a, b) => b.name.length - a.name.length);
		index.set(rules, list);
	}
	return list;
}

/** What the names and counts in an entry come to, whoever carries it. */
interface Reading {
	/** The weight of each thing found, and none where the thing has no listed weight. */
	parts: (number | undefined)[];
	/** Armor and shields it names, which are no load here while they are worn. */
	armor: { id: string; weight?: number }[];
	free?: 'mount' | 'powered';
}

/** A builder works a character out many times over; the same entries come up in every one. */
const readings = new WeakMap<Rules, Map<string, Reading>>();
function reading(entry: string, rules: Rules): Reading {
	let known = readings.get(rules);
	if (!known) readings.set(rules, (known = new Map()));
	let out = known.get(entry);
	if (!out) {
		if (known.size >= 5000) known.clear();
		known.set(entry, (out = read(entry, rules)));
	}
	return out;
}

function read(entry: string, rules: Rules): Reading {
	const out: Reading = { parts: [], armor: [] };
	const text = entry.replace(/,? disguised as .*$/i, '');
	// A share in a buggy is not on anyone's back.
	if (/\ba share in\b/i.test(text)) return { ...out, free: 'mount' };
	const many = quantity(text);
	const { parts } = out;

	// "20 rounds of 9mm" is the rounds and no gun, though a caliber may be a gun's name too.
	const loose = /^\s*\d+(?: silver)? (?:round|shell|slug|arrow|bolt)s?\b/i.test(text);
	const arms = loose ? [] : weaponsNamed(text, rules);
	const lines = loose ? [] : weaponsIn(entry, rules);
	for (const w of arms) parts.push(typeof w.weight === 'number' ? w.weight * many : undefined);
	// A launcher under a rifle is a weapon of its own, but for the Republic's, which is built in.
	const launcher = lines.find((f) => !f.id && f.profile.spec === 'shooting/support');
	if (launcher && !arms.some((w) => launcher.profile.gun === `${w.name} GL`))
		parts.push(typeof launcher.profile.weight === 'number' ? launcher.profile.weight : undefined);

	const rounds = roundsIn(entry);
	const gun = lines.find((w) => /^\d/.test(w.profile.shots ?? ''));
	for (const r of rounds) {
		const each = roundWeight(r.unit, gun && r.unit !== 'shot' ? ammoOf(gun.profile) : text);
		parts.push(each && each * r.n);
	}

	let rest = flat(text);
	for (const n of names(rules)) {
		const at = rest.indexOf(n.name);
		// Few names are in any entry, and this is quicker than trying each one's pattern.
		if (at < 0) continue;
		const hit = n.re.exec(rest);
		if (!hit) continue;
		rest =
			rest.slice(0, hit.index) + '\0'.repeat(hit[0].length) + rest.slice(hit.index + hit[0].length);
		const weight = n.weight === undefined ? undefined : n.weight * many;
		if (!n.carried) {
			out.free ??= 'mount';
			if (weight !== undefined) parts.push(weight);
		} else if (n.powered) out.free ??= 'powered';
		else if (n.kind === 'armor')
			out.armor.push({ id: n.id, ...(weight === undefined ? {} : { weight }) });
		// The rounds themselves are weighed by their count.
		else if (!rounds.length || weight !== undefined) parts.push(weight);
	}
	return out;
}

function weigh(entry: string, worn: ReadonlySet<string>, rules: Rules): BurdenItem {
	const { parts, armor, free } = reading(entry, rules);
	const spare = armor.filter((a) => !worn.has(a.id));
	const all = [...parts, ...spare.map((a) => a.weight)];
	const known = all.filter((p) => p !== undefined);
	const why = free ?? (armor.length && !all.length ? 'worn' : undefined);
	return {
		name: entry,
		...(why ? { free: why } : {}),
		...(known.length ? { weight: round(known.reduce((a, b) => a + b, 0)) } : {}),
		...(known.length && known.length < all.length ? { partly: true } : {})
	};
}

const round = (n: number) => Math.round(n * 100) / 100;

// ---- Strength ----------------------------------------------------------------------------

/** Die types from d4: d4 is 1, d12 is 5, d12+2 is 7. */
const steps = (t: Trait) => stepsAboveD4(t.die) + 1 + (t.bonus ?? 0);
const readDie = (s: string): Trait => {
	const [, die, bonus] = /d(\d+)(?:\+(\d+))?/.exec(s) ?? [];
	return { die: Number(die ?? 4) as Die, bonus: Number(bonus ?? 0) };
};
const dieAt = (n: number) => (n <= 5 ? `d${2 + 2 * n}` : `d12+${n - 5}`);

interface Listed {
	name: string;
	minStr?: string;
	weight?: number;
	powered?: boolean;
}
const listing = (ref: ArmorRef, rules: Rules): Listed | undefined =>
	typeof ref === 'string' ? rules.get('armor', ref) : ref;

/** The heavier of two layers: by weight, and by Minimum Strength where a weight is not known. */
function heavier(a: ArmorRef, b: ArmorRef, rules: Rules): ArmorRef {
	const [x, y] = [listing(a, rules), listing(b, rules)];
	const need = (l: Listed | undefined) => (l?.minStr ? steps(readDie(l.minStr)) : 0);
	const byWeight = x?.weight === undefined || y?.weight === undefined ? 0 : x.weight - y.weight;
	return (byWeight || need(x) - need(y)) < 0 ? b : a;
}

export function burdenOf(doc: CharacterDoc, derived: Derived, mods: Mods, rules: Rules): Burden {
	const pieces = wornPieces(doc.worn, rules);
	const parts = partOfAnother(doc.worn, rules);
	const shield = doc.worn.shield ? rules.get('armor', doc.worn.shield) : undefined;
	const own = [...doc.worn.armor.map((r) => listing(r, rules)), shield];

	// Powered armor lends its wearer a Strength of d12 (Section 8).
	const helped = own.some((p) => p?.powered);
	const strength = Math.max(steps(derived.attributes.strength), helped ? 5 : 0);
	const bears = strength + mods.stat.minstrstep;

	// The heavier of two layers takes a Strength one die type higher (SWADE p. 65).
	const raised = new Set(
		['head', 'torso', 'arms', 'legs'].flatMap((place) => {
			const layers = stack(
				at(
					place,
					pieces.map((p) => ({ ...p.piece, ref: p.ref }))
				)
			);
			const [one, other] = layers.map((l) => l.piece.ref);
			if (!one || !other) return [];
			return [armorKey(heavier(one, other, rules))];
		})
	);
	const forArmor = Math.max(1, bears + mods.stat.wornstrstep);
	const needs: Burden['needs'] = [];
	const weak: Burden['weak'] = [];
	const check = (x: Listed | undefined, more: number) => {
		if (!x?.minStr || x.powered) return;
		const need = steps(readDie(x.minStr)) + more;
		needs.push({ name: x.name, minStr: dieAt(need), ...(more ? { layered: true } : {}) });
		const short = need - forArmor;
		if (short > 0) weak.push({ name: x.name, minStr: dieAt(need), short });
	};
	for (const { ref } of pieces) check(listing(ref, rules), raised.has(armorKey(ref)) ? 1 : 0);
	check(shield, 0);

	const worn: BurdenItem[] = [
		...doc.worn.armor.flatMap((ref): BurdenItem[] => {
			const x = listing(ref, rules);
			if (!x) return [];
			// The weight of a vest with inserts is given for the whole of it.
			const free = x.powered ? 'powered' : parts.has(armorKey(ref)) ? 'worn' : undefined;
			return [
				{
					name: x.name,
					...(x.weight === undefined ? {} : { weight: x.weight }),
					...(free ? { free } : {})
				}
			];
		}),
		...(shield
			? [{ name: shield.name, ...(shield.weight === undefined ? {} : { weight: shield.weight }) }]
			: [])
	];
	const wearing = new Set([
		...doc.worn.armor.filter((r) => typeof r === 'string'),
		...parts,
		...(doc.worn.shield ? [doc.worn.shield] : [])
	]);
	const gear = doc.gear.map((entry): BurdenItem => {
		const found = weigh(entry, wearing, rules);
		const said = doc.carry?.find((c) => c.item === entry);
		if (!said) return found;
		const { free, partly, ...rest } = found;
		const kept = said.left === false ? undefined : said.left ? 'left' : free;
		return {
			...rest,
			...(said.weight === undefined
				? { ...(partly ? { partly } : {}) }
				: { weight: said.weight, stated: true }),
			// A weight of its own is meant to count.
			...(kept && !(said.weight !== undefined && kept !== 'left') ? { free: kept } : {})
		};
	});

	const counted = [...worn, ...gear].filter((i) => !i.free);
	const carried = round(counted.reduce((n, i) => n + (i.weight ?? 0), 0));
	const limit = 20 * Math.max(1, bears);
	return {
		worn,
		gear,
		carried,
		limit,
		level:
			carried > 4 * limit
				? 'over'
				: carried >= 3 * limit
					? 'heavy'
					: carried > limit
						? 'encumbered'
						: 'light',
		unknown: counted.filter((i) => i.weight === undefined || i.partly).length,
		bears: dieAt(forArmor),
		needs,
		weak,
		short: weak.reduce((n, w) => n + w.short, 0)
	};
}

// ---- what it costs -----------------------------------------------------------------------

/** What the load takes from Agility and its skills, running and Vigor against Fatigue. */
export const loadPenalty = (b: Burden): number => (b.level === 'light' ? 0 : -2);

/** What both take from Agility and the skills linked to it. */
export const agilityPenalty = (b: Burden): number => loadPenalty(b) - b.short;

/** Pace under the load and the armor: never below 1 for one who could move (SWADE pp. 66–67). */
export function paceUnder(pace: number, b: Burden): number {
	if (pace <= 1) return pace;
	if (b.level === 'heavy' || b.level === 'over') return 1;
	return Math.max(1, pace + loadPenalty(b) - b.short);
}

const types = (n: number) => (n === 1 ? 'one die type' : `${n} die types`);

/** What the character is under, in a sentence for each; nothing when it is nothing. */
export function burdenText(b: Burden): string[] {
	const out: string[] = [];
	if (b.level !== 'light') {
		out.push(
			`Encumbered: ${b.carried} lb of ${b.limit}. −2 to Pace, running, Agility and its skills, and Vigor against Fatigue.`
		);
		if (b.level === 'heavy')
			out.push(
				'That is three times the limit: Pace 1 for as many rounds as the Vigor die, then a Vigor roll each round or Fatigue.'
			);
		if (b.level === 'over') out.push('That is more than four times the limit: too much to carry.');
	}
	for (const w of b.weak)
		out.push(
			`${w.name} needs Strength ${w.minStr}, ${types(w.short)} more: −${w.short} to Pace, Agility and its skills.`
		);
	return out;
}
