import type { Advance, CharacterDoc, Rules, SkillOption, State } from '@sw-char/engine';

/** "SWADE p. 43", or "Section 5" for the Apocalypto reference. */
export function cite(s: { book: string; page?: number; section?: string }): string {
	if (s.book === 'APOC') return s.section ? `Section ${s.section}` : 'Apocalypto';
	return s.page ? `${s.book} p. ${s.page}` : s.book;
}

export const STATUS_NAMES = {
	draft: 'Draft',
	submitted: 'Submitted',
	approved: 'Approved'
} as const;

/** "Monster, Wild Card" or "NPC, Extra". */
/** Levels to start from. Section 5 gives this campaign's player characters 18 Advances. */
export const LEVELS = [
	{ advances: 0, name: 'Novice' },
	{ advances: 4, name: 'Seasoned' },
	{ advances: 8, name: 'Veteran' },
	{ advances: 12, name: 'Heroic' },
	{ advances: 16, name: 'Legendary' }
] as const;
export const CAMPAIGN_LEVEL = 18;

export function kindName(c: { kind: CharacterDoc['kind']; wildCard: boolean }): string {
	const kind = { pc: 'Player character', npc: 'NPC', monster: 'Monster' }[c.kind];
	return `${kind}, ${c.wildCard ? 'Wild Card' : 'Extra'}`;
}

export const ATTRIBUTE_NAMES = {
	agility: 'Agility',
	smarts: 'Smarts',
	spirit: 'Spirit',
	strength: 'Strength',
	vigor: 'Vigor'
} as const;

/** A Trait id's name: an attribute or a skill. */
export function traitName(id: string, rules: Rules): string {
	return id in ATTRIBUTE_NAMES
		? ATTRIBUTE_NAMES[id as keyof typeof ATTRIBUTE_NAMES]
		: rules.name('skill', id);
}

/** What an Edge's choice is called: a Trait, a background, a power, or the player's words. */
export function choiceName(edge: string, choice: string, rules: Rules): string {
	const takes = rules.get('edge', edge)?.takes;
	if (takes === 'arcane-background') return rules.name('arcane-background', choice);
	if (takes === 'power') return rules.name('power', choice);
	if (takes === 'skill' || takes === 'trait') return traitName(choice, rules);
	return choice;
}

export function raiseLabel(o: SkillOption, rules: Rules, before: State): string {
	const name = rules.name('skill', o.id);
	if (typeof o.raise !== 'string') return `${name}: ${o.specialization || 'new specialization'}`;
	const have = before.skills.get(o.id);
	if (!have) return `${name}, new at d4`;
	return o.die ? `${name} d${have.die} → d${o.die}` : `${name} d${have.die}`;
}

/** An Advance in words, given the character before it. */
export function describeAdvance(adv: Advance, before: State, rules: Rules): string {
	if ('edge' in adv) {
		const choice = adv.choice ? ` (${choiceName(adv.edge, adv.choice, rules)})` : '';
		const powers = adv.powers?.length
			? `: ${adv.powers.map((p) => rules.name('power', p)).join(', ')}`
			: '';
		return `${rules.name('edge', adv.edge)}${choice}${powers}`;
	}
	if ('attribute' in adv) {
		const die = before.attributes[adv.attribute];
		return `${ATTRIBUTE_NAMES[adv.attribute]} d${die} → d${Math.min(12, die + 2)}`;
	}
	if ('hindrance' in adv) {
		const name = rules.name('hindrance', adv.hindrance);
		return adv.to === 'minor' ? `${name} reduced to Minor` : `${name} bought off`;
	}
	return adv.skills
		.map((r) => {
			const id = typeof r === 'string' ? r : r.id;
			const spec = typeof r === 'string' ? undefined : (r.specialization ?? undefined);
			const have = before.skills.get(id);
			const name = rules.name('skill', id);
			if (have && spec !== undefined) return `${name}: ${spec || 'unnamed specialization'}`;
			if (have) return `${name} d${have.die} → d${Math.min(12, have.die + 2)}`;
			const words = spec || (typeof r === 'string' ? undefined : r.text);
			return `${name}${words ? ` (${words})` : ''}, new at d4`;
		})
		.join('; ');
}
