import { formatTrait, type Evaluation, type Rules } from '@sw-char/engine';

/**
 * Why the sheet prints a Trait higher than what was bought: "d12+1 on the sheet, with Skill
 * Bonus (implant)". Undefined when nothing but creation and Advances is in it.
 */
export function onTheSheet(ev: Evaluation, id: string, rules: Rules): string | undefined {
	const { state, derived } = ev;
	const skill = state.skills.get(id);
	const attribute = id as keyof typeof state.attributes;
	const bought = skill
		? { die: skill.die, bonus: skill.bonus }
		: state.attributes[attribute] && {
				die: state.attributes[attribute],
				bonus: state.attributeBonus?.[attribute] ?? 0
			};
	const shown = skill
		? derived.skills.find((s) => s.id === id)?.trait
		: derived.attributes[attribute];
	if (!bought || !shown || formatTrait(bought) === formatTrait(shown)) return undefined;

	const raises = (effects: readonly string[] | undefined, choice?: string) =>
		(effects ?? []).some((src) => {
			const e = rules.effect(src);
			return e.type !== 'stat' && (e.trait === '@' ? choice : e.trait) === id;
		});
	const from = new Map<string, number>();
	const count = (name: string) => from.set(name, (from.get(name) ?? 0) + 1);
	for (const e of state.edges)
		if (raises(rules.get('edge', e.id)?.effects, e.choice)) count(rules.name('edge', e.id));
	for (const a of state.augmentations)
		if (raises(rules.get('augmentation', a.id)?.effects, a.choice))
			count(`${rules.name('augmentation', a.id)} (implant)`);
	const names = [...from].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name));
	return `${formatTrait(shown)} on the sheet${names.length ? `, with ${names.join(' and ')}` : ''}`;
}
