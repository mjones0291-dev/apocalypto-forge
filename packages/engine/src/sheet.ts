/**
 * The character as a play sheet: the same facts as the stat block, in pieces a page can lay out,
 * with what a player needs at the table (net dice, the specialization grid, casting under iron and
 * electron, how many Wounds it can take).
 */
import type { CharacterDoc } from './character.ts';
import { armorPiece, wornPieces, type ArmorPiece } from './armor.ts';
import { agilityPenalty, burdenText, type Burden } from './burden.ts';
import type { Derived } from './derive.ts';
import { formatTrait, type Trait } from './dice.ts';
import type { Evaluation } from './evaluate.ts';
import type { Rules } from './rules.ts';
import {
	abilityText,
	ATTRIBUTE_ORDER,
	augmentationsText,
	byText,
	formatToughness,
	Names,
	paceText,
	rankText,
	signed,
	skillName,
	sortedSkills,
	stated,
	wornText
} from './statblock.ts';
import { offSpecialization, specName, weaponLines, type WeaponLine } from './weapons.ts';

export interface SheetItem {
	name: string;
	/** Its severity, its choice, its range: whatever stands beside the name. */
	detail?: string;
	summary?: string;
}

export interface Sheet {
	name: string;
	kind: CharacterDoc['kind'];
	wildCard: boolean;
	/** "**Legendary** (18 Advances). Wild Card." */
	rank: string;
	attributes: { id: string; name: string; dice: string }[];
	skills: { id: string; name: string; dice: string; specializations: string[] }[];
	/** Section 4: what Shooting and Fighting are rolled at off the character's specializations. */
	shooting?: { rows: { name: string; cells: number[] }[]; columns: string[]; off: Cell[] };
	fighting?: Cell[];
	pace: string;
	/** The load, and what it and the armor cost. `agility` is on Agility and all its skills. */
	burden: Burden & { text: string[]; agility: number };
	parry: string;
	toughness: string;
	size: number;
	/** With the Minimum Strength as worn, which a second layer raises. */
	armor: (ArmorPiece & { minStr?: string })[];
	/** " in a Kevlar vest": the armor behind the Toughness figure. */
	worn: string;
	/** Wounds taken before Incapacitated: 3 for a Wild Card, 0 for an Extra, and more for Size. */
	wounds: number;
	/** Bennies at the start of a session. */
	bennies: number;
	weapons: WeaponLine[];
	hindrances: SheetItem[];
	edges: SheetItem[];
	abilities: string[];
	arcane?: {
		background: string;
		skill: string;
		dice: string;
		powerPoints: number;
		/** Section 6: the casting modifier by place, implants included. */
		places: { place: string; modifier: number; dice: string }[];
		/** What an active military system within 100 yards adds. */
		military: number;
		implants: number;
		powers: (SheetItem & { id: string; pp: string; range: string; duration: string })[];
		open: number;
	};
	augmentations?: string;
	/** Gear that is not on the weapon lines, plus the weapons' own entries for their Wear. */
	gear: { text: string; weapon: boolean }[];
}

interface Cell {
	name: string;
	value: number;
}

/** Section 6's table; the last row is added to the worst of these. */
const PLACES: [string, number][] = [
	['Wild country, away from working machines', 0],
	['A settlement with generators, radios or engines running', -2],
	['In a running vehicle, a machine shop, or among live electronics', -4]
];
const MILITARY = -2;

const FORMS = ['pistol', 'long-gun'];
const LOADING = ['muzzle-loading', 'manual', 'self-loading'];
const MELEE = ['unarmed', 'short-blade', 'long-blade', 'axe-club', 'pole-arm'];

const plus = (t: Trait, n: number) => formatTrait({ die: t.die, bonus: (t.bonus ?? 0) + n });

/** SWADE pp. 178–179: Wounds from Size, and from the abilities that let an Extra take some. */
function woundsOf(doc: CharacterDoc, ev: Evaluation): number {
	const has = (id: string) => ev.state.abilities.some((a) => 'id' in a && a.id === id);
	const { size } = ev.derived;
	const scale = size >= 12 ? 3 : size >= 8 ? 2 : size >= 4 ? 1 : 0;
	return (doc.wildCard ? 3 : has('very-resilient') ? 2 : has('resilient') ? 1 : 0) + scale;
}

function benniesOf(doc: CharacterDoc, ev: Evaluation): number {
	const edge = (id: string) => ev.state.edges.some((e) => e.id === id);
	if (!doc.wildCard) return 0;
	return (
		// A player's character has three, one of the GM's Wild Cards two (SWADE p. 89).
		(doc.kind === 'pc' ? 3 : 2) +
		(edge('great-luck') ? 2 : edge('luck') ? 1 : 0) -
		(ev.state.hindrances.some((h) => h.id === 'bad-luck') ? 1 : 0)
	);
}

function items(list: SheetItem[]): SheetItem[] {
	const out = new Map<string, SheetItem & { n: number }>();
	for (const i of list) {
		const key = `${i.name}|${i.detail ?? ''}`;
		const have = out.get(key);
		if (have) have.n++;
		else out.set(key, { ...i, n: 1 });
	}
	return [...out.values()]
		.sort((a, b) => byText(a.name, b.name))
		.map(({ n, ...i }) => (n > 1 ? { ...i, name: `${i.name} ×${n}` } : i));
}

export function characterSheet(doc: CharacterDoc, ev: Evaluation, rules: Rules): Sheet {
	const { d, note } = stated(doc, ev.derived, rules);
	const names = new Names(rules);
	const own = (id: string) => d.skills.find((s) => s.id === id)?.specializations ?? [];
	const cell = (spec: string): Cell => ({
		name: specName(spec)!,
		value: offSpecialization(spec, own(spec.split('/')[0]!))
	});
	const weapons = weaponLines(doc, ev, rules);
	const armed = new Set(weapons.map((w) => w.from));

	return {
		name: doc.name,
		kind: doc.kind,
		wildCard: doc.wildCard,
		rank: rankText(doc, d),
		attributes: ATTRIBUTE_ORDER.map((a) => ({
			id: a,
			name: rules.name('attribute', a),
			dice: `${formatTrait(d.attributes[a])}${a === 'smarts' && d.animal ? ' (A)' : ''}`
		})),
		skills: sortedSkills(d, rules).map((s) => ({
			id: s.id,
			name: `${skillName(s, rules)}${s.text ? ` (${s.text})` : ''}`,
			dice: formatTrait(s.trait),
			specializations: s.specializations
		})),
		...(own('shooting').length
			? {
					shooting: {
						columns: LOADING.map((l) => specName(`shooting/pistol/${l}`)!.split(', ')[1]!),
						rows: FORMS.map((f) => ({
							name: specName(`shooting/${f}/manual`)!.split(', ')[0]!,
							cells: LOADING.map((l) => cell(`shooting/${f}/${l}`).value)
						})),
						off: [cell('shooting/support'), cell('shooting/aircraft'), cell('shooting/bow')]
					}
				}
			: {}),
		...(own('fighting').length ? { fighting: MELEE.map((m) => cell(`fighting/${m}`)) } : {}),
		burden: {
			...ev.burden,
			text: burdenText(ev.burden),
			agility: agilityPenalty(ev.burden)
		},
		pace: `${paceText(d.pace, ev)}${note('pace')}, running die ${formatTrait(d.runningDie)}`,
		parry: `${d.parry}${note('parry')}${d.parryWithShield === undefined ? '' : ` (${d.parryWithShield} with shield)`}`,
		toughness: `${formatToughness(d)}${note('toughness')}`,
		size: d.size,
		armor: [
			...wornPieces(doc.worn, rules).map((p) => p.piece),
			...(doc.worn.shield ? [armorPiece(doc.worn.shield, rules)].filter((p) => !!p) : [])
		].map((p) => {
			const need = ev.burden.needs.find((n) => n.name === p.name);
			return need ? { ...p, minStr: need.minStr } : p;
		}),
		worn: wornText(doc, rules),
		wounds: woundsOf(doc, ev),
		bennies: benniesOf(doc, ev),
		weapons,
		hindrances: items(
			ev.state.hindrances.map((h) => ({
				name: rules.name('hindrance', h.id),
				detail: [h.major ? 'Major' : 'Minor', h.text].filter(Boolean).join(': '),
				summary: rules.get('hindrance', h.id)?.summary
			}))
		),
		edges: items(
			ev.state.edges.map((e) => ({
				name: rules.name('edge', e.id),
				...(e.choice ? { detail: names.choice(e.choice) } : {}),
				summary: rules.get('edge', e.id)?.summary
			}))
		),
		abilities: ev.state.abilities.map((a) => abilityText(a, rules)),
		...(d.arcane ? { arcane: arcaneOf(doc, d, rules, names) } : {}),
		...(ev.state.augmentations.length
			? { augmentations: augmentationsText(ev.state, d, rules, names) }
			: {}),
		gear: doc.gear.map((text) => ({ text, weapon: armed.has(text) }))
	};
}

function arcaneOf(
	doc: CharacterDoc,
	d: Derived,
	rules: Rules,
	names: Names
): NonNullable<Sheet['arcane']> {
	const ab = d.arcane!;
	const trait = ab.skillTrait ?? { die: 4, bonus: -2 };
	return {
		background: rules.name('arcane-background', ab.background),
		skill: rules.name('skill', ab.skill),
		dice: formatTrait(trait),
		powerPoints: ab.powerPoints,
		places: PLACES.map(([place, base]) => {
			const modifier = base + d.implantPenalty;
			return { place, modifier, dice: plus(trait, modifier) };
		}),
		military: MILITARY,
		implants: d.implantPenalty,
		powers: [...new Set(ab.powers)]
			.map((id) => {
				const p = rules.get('power', id);
				return {
					id,
					name: names.power(id),
					...(doc.powerNotes?.[id] ? { detail: doc.powerNotes[id] } : {}),
					summary: p?.summary,
					pp: `${p?.pp ?? ''}`,
					range: p?.range ?? '',
					duration: p?.duration ?? ''
				};
			})
			.sort((a, b) => byText(a.name, b.name)),
		open: Math.max(0, ab.powersAllowed - ab.powers.length)
	};
}

/** The line a weapon prints: "d12", "d10−2". */
export function netDice(w: WeaponLine): string {
	return plus(w.die, w.modifier);
}
export { signed as signedNumber };
