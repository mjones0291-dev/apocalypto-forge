/**
 * What a sheet fights with, as numbers: a fight keeps one for every version of a sheet in it, so
 * an attack is worked out from the sheet the combatant came with and not from today's rules.
 */
import type { AttributeId, Moment } from '@sw-char/data';
import type { CharacterDoc } from '../character.ts';
import { stepTrait, type Trait } from '../dice.ts';
import type { Evaluation } from '../evaluate.ts';
import type { Rules } from '../rules.ts';
import { characterSheet } from '../sheet.ts';
import { abilityText, Names, stated } from '../statblock.ts';
import { offSpecialization, type AttackSkill, type WeaponLine } from '../weapons.ts';
import { sightIn, type Sight } from './light.ts';
import type { Plus } from './roll.ts';
import { gearKey, wornKey } from './state.ts';
import { stacked, wornPieces, type Layer } from '../armor.ts';
import { loadPenalty } from '../burden.ts';

export type Place = 'head' | 'torso' | 'arms' | 'legs';

/** A piece of armor worn. `key` is where its Wear is kept. */
export interface Worn {
	key: string;
	name: string;
	armor: number;
	covers: Place[];
	/** Its fabric takes 4 off damage from low-velocity rounds (Section 7). */
	ballistic: boolean;
	/** A plate that breaks: cracked by a stopped high-velocity round on this or less on a d6. */
	breaks?: number;
	/** Which layer it is worn as; absent where nobody chose. */
	layer?: Layer;
}

/** Something to attack with. */
export interface Arm {
	/** Its name and what tells it from another of that name. */
	key: string;
	name: string;
	skill: AttackSkill | 'arcane';
	spec?: string;
	die: Trait;
	/** No skill, off specialization, Min Str. */
	penalties: Plus[];
	/** "2d8+1", "d8+d6" with the wielder's Strength in it, "3d6 MBT", "1–3d6" for shot. */
	damage: string;
	/** Its first die is the wielder's Strength. */
	strength: boolean;
	ap: number;
	range?: string;
	/** The most dice it can roll. */
	rof: number;
	burst?: boolean;
	velocity?: 'HV' | 'LV';
	heavy?: boolean;
	silver?: boolean;
	notes?: string;
	/** It is fired from a mount and no other way. */
	mountOnly?: boolean;
	/** The magazine it fires from, by its key in the gearbox. */
	gun?: string;
	/** The gear entry its Wear is kept under. */
	gear?: string;
	/** Part of its wielder: teeth, claws, a fist. */
	natural?: boolean;
	improvised?: boolean;
}

/** An Edge, a Hindrance, an ability or an implant, and when in a fight it matters. */
export interface FightTrait {
	id: string;
	name: string;
	/** What it names: a weapon, a Weakness, a Fear modifier. */
	text?: string;
	n?: number;
	major?: boolean;
	at: Moment[];
	/** What the page says of it when the app leaves it to the GM. */
	summary?: string;
}

export interface Caster {
	background: string;
	skill: string;
	die: Trait;
	untrained: boolean;
	places: { place: string; modifier: number }[];
	military: number;
	powers: {
		id: string;
		name: string;
		pp: string;
		range: string;
		duration: string;
		summary?: string;
	}[];
}

export interface Fighter {
	attributes: Record<AttributeId, Trait>;
	skills: Record<string, { name: string; die: Trait }>;
	size: number;
	/** Without its shield. */
	parry: number;
	/** Without armor. */
	toughness: number;
	/** Armor it was born with, or had put in: it covers everything. */
	natural: number;
	worn: Worn[];
	/** What its armor and its load take from Agility and the skills linked to it. */
	burden?: { armor?: number; load?: number };
	shield?: { key: string; name: string; parry: number; cover: number };
	arms: Arm[];
	traits: FightTrait[];
	/** What it carries to see in the dark with. One saved before fights had a light has none. */
	sights?: Sight[];
	caster?: Caster;
}

/** Skills a fight may call for, by name and linked attribute, whether or not a sheet has them. */
export const SKILLS: Record<string, { name: string; attribute: AttributeId }> = {
	athletics: { name: 'Athletics', attribute: 'agility' },
	battle: { name: 'Battle', attribute: 'smarts' },
	'common-knowledge': { name: 'Common Knowledge', attribute: 'smarts' },
	driving: { name: 'Driving', attribute: 'agility' },
	electronics: { name: 'Electronics', attribute: 'smarts' },
	fighting: { name: 'Fighting', attribute: 'agility' },
	healing: { name: 'Healing', attribute: 'smarts' },
	intimidation: { name: 'Intimidation', attribute: 'spirit' },
	notice: { name: 'Notice', attribute: 'smarts' },
	occult: { name: 'Occult', attribute: 'smarts' },
	performance: { name: 'Performance', attribute: 'spirit' },
	persuasion: { name: 'Persuasion', attribute: 'spirit' },
	repair: { name: 'Repair', attribute: 'smarts' },
	riding: { name: 'Riding', attribute: 'agility' },
	shooting: { name: 'Shooting', attribute: 'agility' },
	stealth: { name: 'Stealth', attribute: 'agility' },
	survival: { name: 'Survival', attribute: 'smarts' },
	taunt: { name: 'Taunt', attribute: 'smarts' },
	thievery: { name: 'Thievery', attribute: 'agility' }
};
/** What the other skills are linked to, which decides how a Test with them is resisted. */
export const LINKED: Record<string, AttributeId> = {
	academics: 'smarts',
	boating: 'agility',
	craft: 'smarts',
	faith: 'spirit',
	focus: 'spirit',
	gambling: 'smarts',
	hacking: 'smarts',
	language: 'smarts',
	piloting: 'agility',
	psionics: 'smarts',
	research: 'smarts',
	science: 'smarts',
	spellcasting: 'smarts',
	trade: 'smarts',
	'weird-science': 'smarts'
};
export const ATTRIBUTES: Record<AttributeId, string> = {
	agility: 'Agility',
	smarts: 'Smarts',
	spirit: 'Spirit',
	strength: 'Strength',
	vigor: 'Vigor'
};
export const isAttribute = (id: string): id is AttributeId => id in ATTRIBUTES;

/** What the rules code reads for itself. Everything else that matters is a reminder on the page. */
export const AUTOMATED = [
	'additional-action',
	'adrenal-surge',
	'ambidextrous',
	'arcane-resistance',
	'assassin',
	'aura-of-courage',
	'autodoc',
	'block',
	'brave',
	'brawler',
	'bruiser',
	'cat-eyes',
	'channeling',
	'combat-acrobat',
	'combat-reflexes',
	'combat-vision',
	'command',
	'construct',
	'crack-shot',
	'dead-shot',
	'demon',
	'dodge',
	'dont-get-im-riled',
	'doomed',
	'double-tap',
	'dread-hc',
	'elan',
	'elderly',
	'elemental',
	'enhanced-vision',
	'fear',
	'fearless',
	'fervor',
	'first-strike',
	'counterattack',
	'forewarning',
	'frenzy',
	'giant-killer',
	'grim-servant-o-death',
	'grit',
	'hard-to-kill',
	'hardened-senses',
	'hardy',
	'harrowed',
	'healer',
	'hells-wrath',
	'hesitant',
	'hold-the-line',
	'holy-unholy-warrior',
	'improved-arcane-resistance',
	'improved-block',
	'improved-cat-eyes',
	'improved-counterattack',
	'improved-dodge',
	'improved-first-strike',
	'improved-frenzy',
	'improved-level-headed',
	'improved-nerves-of-steel',
	'improved-rapid-fire',
	'improved-sweep',
	'improved-trademark-weapon',
	'improvisational-fighter',
	'infravision',
	'invulnerability',
	'iron-jaw',
	'level-headed',
	'low-light-vision',
	'marksman',
	'martial-artist',
	'martial-warrior',
	'master-of-arms',
	'master-tactician',
	'menacing',
	'mighty-blow',
	'mild-mannered',
	'natural-leader',
	'nerves-of-steel',
	'night-terrors',
	'no-mercy',
	'pain-editor',
	'power-punch',
	'power-surge',
	'quick',
	'quick-draw',
	'rapid-fire',
	'redundant-organs',
	'regeneration-fast',
	'rock-and-roll',
	'size',
	'steady-hands',
	'strong-willed',
	'swat',
	'sweep',
	'tactician',
	'targeting-system',
	'tenderfoot',
	'thin-skinned',
	'this-house-is-clean',
	'trademark-weapon',
	'true-grit',
	'two-fisted',
	'two-gun-kid',
	'undead',
	'weakness',
	'weapon-master',
	'yellow'
] as const;
export type AutoTrait = (typeof AUTOMATED)[number];
const automated = new Set<string>(AUTOMATED);
export const isAutomated = (id: string): id is AutoTrait => automated.has(id);

export const traitOf = (x: Fighter, id: AutoTrait): FightTrait | undefined =>
	x.traits.find((t) => t.id === id);
export const has = (x: Fighter, id: AutoTrait): boolean => x.traits.some((t) => t.id === id);
/** How many times it has it: implants may be installed twice. */
export const timesOf = (x: Fighter, id: AutoTrait): number =>
	x.traits.filter((t) => t.id === id).length;

/** What the GM should keep in mind just then: the app does not work these out. */
export const remindersAt = (x: Fighter, at: Moment): FightTrait[] =>
	x.traits.filter((t) => t.at.includes(at) && !isAutomated(t.id));

// ---- reading a sheet -----------------------------------------------------------

const apOf = (ap: number | string | undefined) => (typeof ap === 'number' ? ap : Number(ap) || 0);

/** "1, 3 or 3RB": the highest Rate of Fire, and whether it fires bursts. */
function rateOf(rof: string | undefined): { rof: number; burst?: boolean } {
	const text = rof ?? '1';
	const plain = text.replace(/\d+RB/g, '').match(/\d+/g) ?? ['1'];
	return {
		rof: Math.max(1, ...plain.map(Number)),
		...(/\dRB/.test(text) ? { burst: true } : {})
	};
}

function armOf(w: WeaponLine, doc: CharacterDoc): Arm {
	const listed = doc.gear.includes(w.from);
	const gear = listed ? gearKey(w.from) : undefined;
	// Plain silver has no AP; a relic and hardened silver keep theirs (Section 7).
	const plainSilver = /^silver\b/.test(w.notes ?? '');
	const silver = plainSilver || /\b(?:counts|performs) as silver\b/.test(w.notes ?? '');
	const shots = Number(/^\d+/.exec(w.shots ?? '')?.[0] ?? 0);
	return {
		key: `${w.name}|${w.notes ?? ''}`,
		name: w.name,
		skill: w.skill,
		...(w.spec ? { spec: w.spec } : {}),
		die: w.die,
		penalties: w.penalties,
		damage: w.dice,
		strength: /^Str/.test(w.capped),
		ap: plainSilver ? 0 : apOf(w.ap),
		...(w.range ? { range: w.range } : {}),
		...rateOf(w.rof),
		...(w.velocity ? { velocity: w.velocity } : {}),
		...(w.heavyWeapon ? { heavy: true } : {}),
		...(w.mountOnly ? { mountOnly: true } : {}),
		...(silver ? { silver: true } : {}),
		...(w.notes ? { notes: w.notes } : {}),
		...(shots && gear ? { gun: `${gear}|${w.gun ?? w.name}` } : {}),
		...(gear ? { gear } : { natural: true })
	};
}

export function fighter(doc: CharacterDoc, ev: Evaluation, rules: Rules): Fighter {
	const s = characterSheet(doc, ev, rules);
	const { d } = stated(doc, ev.derived, rules);
	const names = new Names(rules);

	const worn = wornPieces(doc.worn, rules).flatMap(({ ref, piece }): Worn[] => {
		const listed = typeof ref === 'string' ? rules.get('armor', ref) : undefined;
		const a = typeof ref === 'string' ? listed : ref;
		// A piece the ruleset does not list says nothing of bullets; the GM can.
		if (!a) return [];
		return [
			{
				key: wornKey(a.name),
				name: a.name,
				armor: a.armor,
				covers: a.covers as Place[],
				ballistic: Boolean(listed && listed.ballistic !== 'none'),
				...(piece.layer ? { layer: piece.layer } : {}),
				...(listed?.breaks ? { breaks: listed.breaks } : {})
			}
		];
	});
	const shield = doc.worn.shield ? rules.get('armor', doc.worn.shield) : undefined;

	const traits: FightTrait[] = [];
	const add = (
		kind: 'edge' | 'hindrance' | 'ability' | 'augmentation',
		id: string,
		more: Partial<FightTrait> = {}
	) => {
		const item = rules.get(kind, id);
		const at = item?.combat ?? [];
		traits.push({
			id,
			name: item?.name ?? id,
			at,
			...(item && at.length && !isAutomated(id) ? { summary: item.summary } : {}),
			...more
		});
	};
	for (const e of ev.state.edges)
		if (rules.get('edge', e.id)?.combat?.length || isAutomated(e.id))
			add('edge', e.id, e.choice ? { text: names.choice(e.choice) } : {});
	for (const h of ev.state.hindrances)
		if (rules.get('hindrance', h.id)?.combat?.length || isAutomated(h.id))
			add('hindrance', h.id, {
				...(h.major ? { major: true } : {}),
				...(h.text ? { text: h.text } : {})
			});
	for (const a of ev.state.augmentations)
		if (rules.get('augmentation', a.id)?.combat?.length || isAutomated(a.id))
			add('augmentation', a.id);
	for (const a of ev.state.abilities) {
		const name = abilityText(a, rules);
		if (!('id' in a))
			// An ability of its own is in the GM's words, so the GM is reminded of it every time.
			traits.push({
				id: 'own',
				name: name.replace(/\*/g, ''),
				at: ['attack', 'attacked', 'damage', 'hurt', 'turn']
			});
		else if (rules.get('ability', a.id)?.combat?.length || isAutomated(a.id))
			add('ability', a.id, {
				name,
				...(a.text ? { text: a.text } : {}),
				...(a.value === undefined ? {} : { n: a.value })
			});
	}

	const skills = Object.fromEntries(
		s.skills.map((k) => [
			k.id,
			{ name: k.name, die: d.skills.find((x) => x.id === k.id)?.trait ?? { die: 4 } }
		])
	) as Fighter['skills'];

	const out: Fighter = {
		attributes: d.attributes,
		skills,
		size: d.size,
		parry: d.parry,
		toughness: d.toughness - d.armor,
		natural: ev.derived.armor - tors(worn),
		worn,
		...(shield
			? {
					shield: {
						key: `worn:${shield.name}`,
						name: shield.name,
						parry: shield.parry ?? 0,
						cover: shield.cover ?? 0
					}
				}
			: {}),
		arms: s.weapons.map((w) => armOf(w, doc)),
		traits
	};
	const load = loadPenalty(ev.burden);
	if (load || ev.burden.short)
		out.burden = {
			...(ev.burden.short ? { armor: -ev.burden.short } : {}),
			...(load ? { load } : {})
		};
	// A sight on a weapon is that weapon's: its entry says so.
	const armed = new Set(s.weapons.map((w) => w.from));
	const sights = doc.gear.flatMap((g) => (armed.has(g) ? [] : (sightIn(g, gearKey(g)) ?? [])));
	if (sights.length) out.sights = sights;
	out.arms.push(
		...bareHands(out, d.skills.find((k) => k.id === 'fighting')?.specializations ?? [])
	);
	if (d.arcane && s.arcane)
		out.caster = {
			background: d.arcane.background,
			skill: s.arcane.skill,
			die: d.arcane.skillTrait ?? { die: 4 },
			untrained: !d.arcane.skillTrait,
			places: s.arcane.places.map(({ place, modifier }) => ({ place, modifier })),
			military: s.arcane.military,
			powers: s.arcane.powers.map((p) => ({
				id: p.id,
				name: p.name,
				pp: p.pp,
				range: p.range,
				duration: p.duration,
				...(p.summary ? { summary: p.summary } : {})
			}))
		};
	return out;
}

/** The best worn layer and half the next (SWADE p. 65). */
const tors = (worn: Worn[]) => stacked(worn.filter((w) => w.covers.includes('torso')));

export const UNARMED = 'Unarmed|';
/** Fists, and a long gun's butt when there is nothing better (SWADE pp. 102, 104). */
function bareHands(x: Fighter, own: string[]): Arm[] {
	const fighting = x.skills.fighting;
	const strength = x.attributes.strength;
	const extra = strength.bonus ? `+${strength.bonus}` : '';
	const penalties = (spec: string): Plus[] => {
		if (!fighting) return [{ value: -2, reason: 'unskilled' }];
		const off = offSpecialization(spec, own);
		return off ? [{ value: off, reason: 'off specialization' }] : [];
	};
	const die = fighting?.die ?? { die: 4 };
	const taught = (['brawler', 'bruiser', 'martial-artist', 'martial-warrior'] as const).filter(
		(id) => has(x, id)
	).length;
	const fist = taught ? `+d${stepTrait({ die: 4 }, taught - 1).die}` : '';
	const arms: Arm[] = [
		{
			key: UNARMED,
			name: 'Unarmed',
			skill: 'fighting',
			spec: 'fighting/unarmed',
			die,
			penalties: penalties('fighting/unarmed'),
			damage: `d${strength.die}${fist}${extra}`,
			strength: true,
			ap: 0,
			rof: 1,
			natural: true
		}
	];
	const long = x.arms.find((a) => a.spec?.startsWith('shooting/long-gun') && a.gear);
	if (long)
		arms.push({
			key: 'Rifle butt|',
			name: `${long.name}, the butt`,
			skill: 'fighting',
			spec: 'fighting/axe-club',
			die,
			penalties: penalties('fighting/axe-club'),
			damage: `d${strength.die}+d${Math.min(6, strength.die)}${extra}`,
			strength: true,
			ap: 0,
			rof: 1,
			gear: long.gear!,
			improvised: true
		});
	return arms;
}
