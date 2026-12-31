import type { Advance, OptionStatus, Rules, SkillOption, StepOptions } from '@sw-char/engine';

export type SkillRaise = Extract<Advance, { skills: unknown }>['skills'][number];

export interface BuyChoice {
	key: string;
	name: string;
	/** What the raise becomes when this is chosen. */
	raise: SkillRaise;
	status: OptionStatus;
	reasons: string[];
	/** It cannot be chosen here. What the raise already is always can. */
	disabled: boolean;
}

export interface RaiseField {
	/** The skill is new with this raise, so the raise names its first specialization. */
	isNew: boolean;
	/** What the raise can be changed to; empty when only the player's own words will do. */
	choices: BuyChoice[];
	/** The key of the choice it is now; '' when nothing is named yet. */
	value: string;
	/** Set when the specialization is in the player's own words, as Craft's are. */
	words?: string;
}

const DIE = 'die';
const WORDS = 'words';
const keyFor = (spec: string) => `spec:${spec}`;

/** A skill's listed specializations, with any others it has: an older document may name one. */
export function listed(list: readonly string[] | undefined, have: readonly string[]): string[] {
	return [...new Set([...(list ?? []), ...have])];
}

/**
 * What one raise of a skill Advance can be changed to where it stands: which specialization a new
 * skill starts with, or, for a skill already held, its die or a further specialization. Undefined
 * for a skill that has no specializations.
 */
export function raiseField(
	step: StepOptions,
	raises: readonly SkillRaise[],
	i: number,
	rules: Rules
): RaiseField | undefined {
	const r = raises[i]!;
	const id = typeof r === 'string' ? r : r.id;
	const spec = typeof r === 'string' ? undefined : r.specialization;
	const item = rules.get('skill', id);
	if (!item?.specialized) return undefined;
	const open = !item.specializations?.length;
	const have = step.state.skills.get(id);

	if (!have) {
		const names = open ? [] : listed(item.specializations, spec ? [spec] : []);
		return {
			isNew: true,
			choices: names.map((s) => ({
				key: keyFor(s),
				name: s,
				raise: { id, specialization: s },
				status: 'ok',
				reasons: [],
				disabled: false
			})),
			value: spec ? keyFor(spec) : '',
			...(open ? { words: spec ?? '' } : {})
		};
	}

	const value = spec === undefined ? DIE : open ? WORDS : keyFor(spec);
	const options = step.skills(raises.filter((_, j) => j !== i)).filter((o) => o.id === id);
	const toChoice = (o: SkillOption): Omit<BuyChoice, 'disabled'> => {
		const { raise, status, reasons } = o;
		if (typeof raise === 'string')
			return {
				key: DIE,
				name: o.die ? `Raise to d${o.die}` : `Raise past d${have.die}`,
				raise,
				status,
				reasons
			};
		return raise.specialization
			? {
					key: keyFor(raise.specialization),
					name: `Add ${raise.specialization}`,
					raise,
					status,
					reasons
				}
			: { key: WORDS, name: 'Add a specialization', raise, status, reasons };
	};
	const found = options.map(toChoice);
	// One it already has, or that the rules do not list: shown, so that it can be changed.
	if (!found.some((c) => c.key === value))
		found.push({ key: value, name: `Add ${spec}`, raise: r, status: 'blocked', reasons: [] });
	// In an Advance that breaks a rule already, every way out of it stays open.
	const broken = found.find((c) => c.key === value)!.status === 'blocked';
	return {
		isNew: false,
		choices: found.map((c) => ({
			...c,
			disabled: c.status === 'blocked' && c.key !== value && !broken
		})),
		value,
		...(open && spec !== undefined ? { words: spec } : {})
	};
}

export interface Start {
	/** The Advance that brings the skill in, and so names its first specialization. */
	n: number;
	field: RaiseField;
	/** That Advance with the skill's raise changed, and anything else it buys kept. */
	becomes(raise: SkillRaise): Advance;
}

/**
 * Where a specialized skill that was not taken at creation comes in. Undefined for one that was,
 * that no Advance has, or that has no specializations.
 */
export function startOf(
	id: string,
	advances: readonly Advance[],
	steps: readonly StepOptions[],
	rules: Rules
): Start | undefined {
	for (const [at, adv] of advances.entries()) {
		if (!('skills' in adv)) continue;
		const i = adv.skills.findIndex((r) => (typeof r === 'string' ? r : r.id) === id);
		if (i < 0) continue;
		const step = steps[at + 1];
		const field = step && raiseField(step, adv.skills, i, rules);
		if (!field?.isNew) return undefined;
		return {
			n: at + 1,
			field,
			becomes: (raise) => ({ skills: adv.skills.map((r, j) => (j === i ? raise : r)) })
		};
	}
	return undefined;
}
