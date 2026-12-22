import { EFFECT_STATS, type AttributeId, type EffectStat, type RankId } from '@sw-char/data';
import type { AbilityEntry, AugmentationEntry } from './character.ts';
import {
	compareTraits,
	formatTrait,
	rankIndex,
	RANK_NAMES,
	stepTrait,
	type Die,
	type Trait
} from './dice.ts';
import type { Rules } from './rules.ts';

export interface SkillState {
	id: string;
	die: Die;
	/** A stated +N past d12 (NPC sheets); implants and Edges add theirs as effects. */
	bonus: number;
	specializations: string[];
	text?: string;
	/** A creature's own Trait, which the ruleset has no skill for. */
	name?: string;
}

export interface EdgeState {
	id: string;
	choice?: string;
	powers: string[];
	/** Where it was taken ("creation", "Advance 7") and the Rank it was taken at. */
	at: string;
	rank: RankId;
}

export interface HindranceState {
	id: string;
	major: boolean;
	text?: string;
}

/** The character's choices as they stand: natural traits, before any effect. */
export interface State {
	wildCard: boolean;
	advances: number;
	rank: RankId;
	attributes: Record<AttributeId, Die>;
	skills: Map<string, SkillState>;
	hindrances: HindranceState[];
	edges: EdgeState[];
	coreSkill?: string;
	augmentations: AugmentationEntry[];
	// What only a sheet states: a creature's attributes past their die, its own Pace, its abilities.
	attributeBonus?: Partial<Record<AttributeId, number>>;
	animal?: boolean;
	pace?: number;
	runningDie?: Die;
	abilities: AbilityEntry[];
}

/** A copy that can be advanced without touching the original. */
export function cloneState(s: State): State {
	return {
		...s,
		attributes: { ...s.attributes },
		skills: new Map(
			[...s.skills].map(([k, v]) => [k, { ...v, specializations: [...v.specializations] }])
		),
		hindrances: s.hindrances.map((h) => ({ ...h })),
		edges: [...s.edges],
		augmentations: [...s.augmentations]
	};
}

/** Everything Edges, Hindrances and implants add to the sheet. */
export interface Mods {
	stat: Record<EffectStat, number>;
	step: Map<string, number>;
	bonus: Map<string, number>;
}

const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);

export function hindranceEffects(h: HindranceState, rules: Rules): readonly string[] {
	const item = rules.get('hindrance', h.id);
	return (h.major && item?.effectsMajor) || (item?.effects ?? []);
}

/** Hindrances that come with a Major one, such as Very Young's Small, and are not listed too. */
export function includedHindrances(list: HindranceState[], rules: Rules): string[] {
	return list
		.flatMap((h) => (h.major && rules.get('hindrance', h.id)?.majorIncludes) || [])
		.filter((id) => !list.some((h) => h.id === id));
}

export function collectMods(state: State, rules: Rules): Mods {
	const mods: Mods = {
		stat: Object.fromEntries(EFFECT_STATS.map((s) => [s, 0])) as Record<EffectStat, number>,
		step: new Map(),
		bonus: new Map()
	};
	const apply = (list: readonly string[], choice?: string, times = 1) => {
		for (const src of list) {
			const e = rules.effect(src);
			if (e.type === 'stat') {
				mods.stat[e.stat] += e.value * times;
				continue;
			}
			const trait = e.trait === '@' ? choice : e.trait;
			if (trait) add(e.type === 'step' ? mods.step : mods.bonus, trait, e.value);
		}
	};
	for (const e of state.edges) {
		const item = rules.get('edge', e.id);
		if (item) apply(item.effects, e.choice);
	}
	for (const h of state.hindrances) apply(hindranceEffects(h, rules));
	for (const id of includedHindrances(state.hindrances, rules))
		apply(rules.get('hindrance', id)?.effects ?? []);
	for (const a of state.augmentations) {
		const item = rules.get('augmentation', a.id);
		if (item) apply(item.effects, a.choice);
	}
	for (const a of state.abilities) {
		const item = 'id' in a ? rules.get('ability', a.id) : undefined;
		// "Size 2" applies Size's effect twice.
		if (item && 'id' in a)
			apply(item.effects, undefined, item.takes === 'number' ? (a.value ?? 0) : 1);
	}
	return mods;
}

export function attributeTrait(state: State, mods: Mods, a: AttributeId): Trait {
	const bonus = state.attributeBonus?.[a];
	return stepTrait(
		{ die: state.attributes[a], ...(bonus ? { bonus } : {}) },
		mods.step.get(a) ?? 0
	);
}

export function skillTrait(state: State, mods: Mods, id: string): Trait | undefined {
	const s = state.skills.get(id);
	if (!s) return undefined;
	const t = stepTrait({ die: s.die, bonus: s.bonus }, mods.step.get(id) ?? 0);
	const bonus = (t.bonus ?? 0) + (mods.bonus.get(id) ?? 0);
	return bonus ? { die: t.die, bonus } : { die: t.die };
}

/** The character's Arcane Background, from the Edge that grants it. */
export function arcaneBackground(state: State, rules: Rules): string | undefined {
	for (const e of state.edges) {
		const item = rules.get('edge', e.id);
		if (item?.grants) return item.grants;
		if (item?.takes === 'arcane-background' && e.choice) return e.choice;
	}
	return undefined;
}

export function knownPowers(state: State): string[] {
	return state.edges.flatMap((e) => e.powers);
}

export type ReqResult = 'met' | 'unmet' | 'gm';

/** Whether one requirement string holds; `gm` when only the GM can judge it. */
export function checkRequirement(
	source: string,
	state: State,
	rules: Rules,
	mods: Mods,
	rank: RankId
): ReqResult {
	const req = rules.requirement(source);
	let gm = false;
	for (const a of req.anyOf) {
		let ok = false;
		switch (a.type) {
			case 'rank':
				ok = rankIndex(rank) >= rankIndex(a.rank);
				break;
			case 'attribute':
				ok = compareTraits(attributeTrait(state, mods, a.attribute), a.min) >= 0;
				break;
			case 'skill': {
				const t = skillTrait(state, mods, a.skill);
				ok = !!t && compareTraits(t, a.min) >= 0;
				break;
			}
			case 'arcane': {
				const ab = arcaneBackground(state, rules);
				const skill = ab ? rules.get('arcane-background', ab)?.skill : undefined;
				const t = skill ? skillTrait(state, mods, skill) : undefined;
				ok = !!t && compareTraits(t, a.min) >= 0;
				break;
			}
			case 'edge':
				ok = state.edges.some((e) => e.id === a.edge) !== a.negate;
				break;
			case 'hindrance':
				ok = state.hindrances.some((h) => h.id === a.hindrance) !== a.negate;
				break;
			case 'ab': {
				const ab = arcaneBackground(state, rules);
				ok = (a.ab === 'any' ? !!ab : ab === a.ab) !== a.negate;
				break;
			}
			case 'power':
				ok = knownPowers(state).includes(a.power);
				break;
			case 'wildcard':
				ok = state.wildCard;
				break;
			case 'gm':
				gm = true;
				break;
		}
		if (ok) return 'met';
	}
	return gm ? 'gm' : 'unmet';
}

/** A requirement in words: `rank>=seasoned` is "Seasoned", `a | b` is "a or b". */
export function describeRequirement(source: string, rules: Rules): string {
	return rules
		.requirement(source)
		.anyOf.map((a) => {
			switch (a.type) {
				case 'rank':
					return `${RANK_NAMES[a.rank]} Rank`;
				case 'attribute':
					return `${rules.name('attribute', a.attribute)} ${formatTrait(a.min)}`;
				case 'skill':
					return `${rules.name('skill', a.skill)} ${formatTrait(a.min)}`;
				case 'arcane':
					return `arcane skill ${formatTrait(a.min)}`;
				case 'edge':
					return `${a.negate ? 'not having ' : ''}${rules.name('edge', a.edge)}`;
				case 'hindrance':
					return `${a.negate ? 'not having ' : ''}${rules.name('hindrance', a.hindrance)}`;
				case 'ab': {
					const name =
						a.ab === 'any'
							? 'an Arcane Background'
							: `Arcane Background (${rules.name('arcane-background', a.ab)})`;
					return `${a.negate ? 'not having ' : ''}${name}`;
				}
				case 'power':
					return `the ${rules.name('power', a.power)} power`;
				case 'wildcard':
					return 'a Wild Card';
				case 'gm':
					return a.text;
			}
		})
		.join(' or ');
}
