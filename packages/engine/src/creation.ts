/** What a character has to spend at creation. Validation, the builder and the generator share it. */
import type { CharacterDoc, HindranceEntry } from './character.ts';
import type { Rules } from './rules.ts';
import { hindranceEffects, type HindranceState } from './state.ts';

export interface CreationBudget {
	attributes: number;
	/** Skill points for any skill. */
	skills: number;
	/** Further ones for skills linked to Smarts only (Elderly). */
	smartsSkills: number;
	edges: number;
	/** Hindrances taken that change each of these, by name. */
	because: Record<'attributes' | 'skills' | 'smartsSkills' | 'edges', string[]>;
}

type Creation = Extract<CharacterDoc['build'], { mode: 'ledger' }>['creation'];

export function hindranceStates(list: HindranceEntry[], rules: Rules): HindranceState[] {
	return list.map((h) => ({
		id: h.id,
		major: h.major ?? rules.get('hindrance', h.id)?.severity === 'major',
		...(h.text ? { text: h.text } : {})
	}));
}

const STATS = {
	attributepoints: 'attributes',
	skillpoints: 'skills',
	smartsskillpoints: 'smartsSkills',
	edges: 'edges'
} as const;

/**
 * The ruleset's points and the free human Edge, what Hindrance points buy, and what Blind,
 * Elderly and Young change. It reads creation's own Hindrances: buying one off later changes
 * nothing here.
 */
export function creationBudget(
	c: Pick<Creation, 'hindrances' | 'hindrancePoints'>,
	rules: Rules
): CreationBudget {
	const budget: CreationBudget = {
		attributes: rules.setting('attributePoints', 5) + c.hindrancePoints.attributes,
		skills: rules.setting('skillPoints', 15) + c.hindrancePoints.skills,
		smartsSkills: 0,
		edges: (rules.setting('humanFreeEdge', true) ? 1 : 0) + c.hindrancePoints.edges,
		because: { attributes: [], skills: [], smartsSkills: [], edges: [] }
	};
	for (const h of hindranceStates(c.hindrances, rules))
		for (const source of hindranceEffects(h, rules)) {
			const e = rules.effect(source);
			if (e.type !== 'stat' || !(e.stat in STATS)) continue;
			const part = STATS[e.stat as keyof typeof STATS];
			budget[part] += e.value;
			budget.because[part].push(rules.name('hindrance', h.id));
		}
	return budget;
}
