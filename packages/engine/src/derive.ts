import { ATTRIBUTE_IDS, type AttributeId, type RankId } from '@sw-char/data';
import type { ArmorRef } from './character.ts';
import { halfDie, stepTrait, stepsAboveD4, type Die, type Trait } from './dice.ts';
import type { Rules } from './rules.ts';
import {
	arcaneBackground,
	attributeTrait,
	collectMods,
	knownPowers,
	skillTrait,
	type Mods,
	type State
} from './state.ts';

export interface Derived {
	rank: RankId;
	advances: number;
	/** Attributes with implants and Edges applied. */
	attributes: Record<AttributeId, Trait>;
	skills: { id: string; trait: Trait; specializations: string[]; text?: string; name?: string }[];
	/** Smarts is on the animal scale. */
	animal: boolean;
	size: number;
	pace: number;
	runningDie: Trait;
	parry: number;
	/** Parry with the shield carried, when there is one. */
	parryWithShield?: number;
	/** Toughness with worn armor, and the armor part of it: "16 (6)". */
	toughness: number;
	armor: number;
	/** The modifier to the Fear check it causes (0 for a plain one); absent when it causes none. */
	fear?: number;
	arcane?: {
		background: string;
		skill: string;
		skillTrait?: Trait;
		powerPoints: number;
		powersAllowed: number;
		powers: string[];
	};
	strain: { total: number; cyber: number; biotech: number; limit: number; max: number };
	/** Section 6: −1 to casting above 2 cyber Strain, −2 above 4. */
	implantPenalty: number;
	/** Skills priced against natural attributes, as Section 16's Build line counts them. */
	skillPoints: number;
	attributeSteps: number;
}

/** What one skill costs from scratch: 1 per step up to its linked attribute, 2 above (SWADE p. 18). */
export function priceSkill(die: Die, attribute: Die, core: boolean): number {
	let cost = core ? 0 : 1;
	for (let cur = 4; cur < die; cur += 2) cost += cur < attribute ? 1 : 2;
	return cost;
}

/**
 * Section 4: each specialization past the first costs a point. Section 16 gave veterans more for
 * nothing; the GM ruled (December 2026) that they follow the same rule as everyone.
 */
export function paidSpecializations(count: number): number {
	return Math.max(0, count - 1);
}

export function coreSkills(state: State, rules: Rules): Set<string> {
	const core = new Set(
		rules
			.all('skill')
			.filter((s) => s.core)
			.map((s) => s.id)
	);
	if (state.coreSkill) core.add(state.coreSkill);
	return core;
}

/**
 * Skill points the current skills are worth, priced against the given attributes; or only those
 * in skills linked to one attribute.
 */
export function skillPoints(
	state: State,
	rules: Rules,
	attributes: Record<AttributeId, Die>,
	linked?: AttributeId
): number {
	const core = coreSkills(state, rules);
	let total = 0;
	for (const s of state.skills.values()) {
		const item = rules.get('skill', s.id);
		if (!item || (linked && item.attribute !== linked)) continue;
		total += priceSkill(s.die, attributes[item.attribute], core.has(s.id));
		if (item.specialized) total += paidSpecializations(s.specializations.length);
	}
	return total;
}

export interface ArmorPiece {
	name: string;
	armor: number;
	covers: string[];
	parry?: number;
}

export function armorPiece(ref: ArmorRef, rules: Rules): ArmorPiece | undefined {
	if (typeof ref !== 'string') return ref;
	const a = rules.get('armor', ref);
	return a && { name: a.name, armor: a.armor, covers: a.covers, parry: a.parry };
}

/** The torso layers that count, best first: the best piece and one more (SWADE p. 92). */
export function torsoLayers(pieces: ArmorPiece[]): { piece: ArmorPiece; adds: number }[] {
	return pieces
		.filter((p) => p.covers.includes('torso'))
		.sort((a, b) => b.armor - a.armor)
		.slice(0, 2)
		.map((piece, i) => ({ piece, adds: i === 0 ? piece.armor : Math.floor(piece.armor / 2) }))
		.filter((l) => l.adds > 0);
}

/** Torso armor: the best piece, plus half of one more layer (SWADE p. 92). */
export function torsoArmor(pieces: ArmorPiece[]): number {
	return torsoLayers(pieces).reduce((n, l) => n + l.adds, 0);
}

export function derive(
	state: State,
	rules: Rules,
	worn: { armor: ArmorRef[]; shield?: string },
	mods: Mods = collectMods(state, rules)
): Derived {
	const attributes = Object.fromEntries(
		ATTRIBUTE_IDS.map((a) => [a, attributeTrait(state, mods, a)])
	) as Record<AttributeId, Trait>;
	const skills = [...state.skills.values()]
		.map((s) => ({
			id: s.id,
			trait: skillTrait(state, mods, s.id)!,
			specializations: s.specializations,
			...(s.text ? { text: s.text } : {}),
			...(s.name ? { name: s.name } : {})
		}))
		.sort((a, b) => (a.id < b.id ? -1 : 1));

	const size = mods.stat.size;
	const fighting = skillTrait(state, mods, 'fighting');
	const parry = 2 + (fighting ? halfDie(fighting) : 0) + mods.stat.parry;
	const shield = worn.shield ? rules.get('armor', worn.shield) : undefined;

	const pieces = worn.armor.map((r) => armorPiece(r, rules)).filter((p) => !!p);
	const armor = torsoArmor(pieces) + mods.stat.armor;
	const base = 2 + halfDie(attributes.vigor) + size + mods.stat.toughness;

	let arcane: Derived['arcane'];
	const abId = arcaneBackground(state, rules);
	const ab = abId ? rules.get('arcane-background', abId) : undefined;
	if (ab) {
		const t = skillTrait(state, mods, ab.skill);
		arcane = {
			background: ab.id,
			skill: ab.skill,
			...(t ? { skillTrait: t } : {}),
			// SWADE p. 47: Power Points taken at Legendary give 2, not 5.
			powerPoints:
				ab.startingPp +
				mods.stat.pp -
				3 * state.edges.filter((e) => e.id === 'power-points' && e.rank === 'legendary').length,
			powersAllowed: ab.gmSets ? knownPowers(state).length : ab.startingPowers + mods.stat.powers,
			powers: knownPowers(state)
		};
	}

	let cyber = 0;
	let biotech = 0;
	for (const a of state.augmentations) {
		const strain = rules.get('augmentation', a.id)?.strain ?? 0;
		if (a.type === 'cyber') cyber += strain;
		else biotech += strain;
	}
	const lower = Math.min(attributes.spirit.die, attributes.vigor.die);
	const fear = state.abilities.find((a) => 'id' in a && a.id === 'fear');

	return {
		rank: state.rank,
		advances: state.advances,
		attributes,
		skills,
		animal: !!state.animal,
		size,
		pace: (state.pace ?? 6) + mods.stat.pace,
		runningDie: stepTrait({ die: state.runningDie ?? 6 }, mods.stat.runningdie),
		parry,
		...(shield?.parry ? { parryWithShield: parry + shield.parry } : {}),
		toughness: base + armor,
		armor,
		...(fear ? { fear: 'value' in fear ? (fear.value ?? 0) : 0 } : {}),
		...(arcane ? { arcane } : {}),
		strain: {
			total: cyber + biotech,
			cyber,
			biotech,
			limit: lower / 2 + mods.stat.strainlimit,
			max: lower + mods.stat.strainlimit
		},
		implantPenalty: cyber > 4 ? -2 : cyber > 2 ? -1 : 0,
		skillPoints: skillPoints(state, rules, state.attributes),
		attributeSteps: ATTRIBUTE_IDS.reduce((n, a) => n + stepsAboveD4(state.attributes[a]), 0)
	};
}
