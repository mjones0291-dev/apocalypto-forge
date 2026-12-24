/**
 * The requirements and effects DSL.
 *
 * Requirements (an item's list must all hold; `|` inside one string means "or"):
 *
 *   rank>=veteran                 Rank
 *   agility>=d8                   attribute (agility, smarts, spirit, strength, vigor)
 *   skill:fighting>=d8            skill, any specialization
 *   arcane>=d8                    the character's arcane skill
 *   edge:marksman                 has the Edge
 *   hindrance:elderly             has the Hindrance
 *   ab:any  ab:witch              has an Arcane Background (any, or that one)
 *   power:teleport                knows the power
 *   wildcard                      is a Wild Card
 *   gm:<text>                     a condition the GM judges; the builder only warns
 *   !edge:x  !hindrance:x  !ab:x  negation of an edge, hindrance or background test
 *
 * Effects change the sheet. Anything situational stays in the summary, not here.
 *
 *   parry +1   toughness +1   size +1   pace +2   runningdie +1   pp +5   powers +2
 *   armor +2   bennies +1     strainlimit +2 (Strain Limit and maximum, SFC p. 113)
 *   minstrstep +1 (Strength one die higher for Minimum Strength and Encumbrance)
 *   wornstrstep -1 (the same for the Minimum Strength of armor and worn gear alone)
 *   attributepoints -1   skillpoints -2   edges +1   smartsskillpoints +5
 *                                 what a Hindrance changes at creation; the last is for skills
 *                                 linked to Smarts only
 *   step:agility +1               raise an attribute or skill one die type
 *   bonus:shooting +1             add a flat bonus to the trait's total (d12+1)
 *   step:@ +1   bonus:@ +1        the same, to the trait chosen when the item is taken
 *                                 (an item with `takes: attribute`, `skill` or `trait`)
 */

export const RANK_IDS = ['novice', 'seasoned', 'veteran', 'heroic', 'legendary'] as const;
export const ATTRIBUTE_IDS = ['agility', 'smarts', 'spirit', 'strength', 'vigor'] as const;
export const EFFECT_STATS = [
	'parry',
	'toughness',
	'size',
	'pace',
	'runningdie',
	'pp',
	'powers',
	'armor',
	'bennies',
	'minstrstep',
	'wornstrstep',
	'strainlimit',
	'attributepoints',
	'skillpoints',
	'smartsskillpoints',
	'edges'
] as const;

type RankId = (typeof RANK_IDS)[number];
type AttributeId = (typeof ATTRIBUTE_IDS)[number];
export type EffectStat = (typeof EFFECT_STATS)[number];

/** A die as a number of steps: d4 = 4 … d12 = 12, plus a bonus for d12+N. */
export interface DieValue {
	die: 4 | 6 | 8 | 10 | 12;
	bonus: number;
}

export type ReqAtom =
	| { type: 'rank'; rank: RankId }
	| { type: 'attribute'; attribute: AttributeId; min: DieValue }
	| { type: 'skill'; skill: string; min: DieValue }
	| { type: 'arcane'; min: DieValue }
	| { type: 'edge'; edge: string; negate: boolean }
	| { type: 'hindrance'; hindrance: string; negate: boolean }
	| { type: 'ab'; ab: string; negate: boolean }
	| { type: 'power'; power: string }
	| { type: 'wildcard' }
	| { type: 'gm'; text: string };

/** One requirement string: any of its alternatives satisfies it. */
export interface Requirement {
	source: string;
	anyOf: ReqAtom[];
}

export type Effect =
	| { type: 'stat'; stat: EffectStat; value: number }
	| { type: 'step'; trait: string; value: number }
	| { type: 'bonus'; trait: string; value: number };

export class DslError extends Error {}

const ID = '[a-z0-9][a-z0-9-]*';
const DIE = 'd(4|6|8|10|12)(?:\\+(\\d+))?';

function die(m: RegExpMatchArray, at: number): DieValue {
	return { die: Number(m[at]) as DieValue['die'], bonus: m[at + 1] ? Number(m[at + 1]) : 0 };
}

function parseAtom(raw: string): ReqAtom {
	const s = raw.trim();
	let m: RegExpMatchArray | null;
	if (s.startsWith('gm:')) {
		const text = s.slice(3).trim();
		if (!text) throw new DslError(`empty gm: condition`);
		return { type: 'gm', text };
	}
	const negate = s.startsWith('!');
	const t = negate ? s.slice(1) : s;
	if ((m = t.match(new RegExp(`^(edge|hindrance|ab):(${ID})$`)))) {
		const kind = m[1] as 'edge' | 'hindrance' | 'ab';
		const id = m[2]!;
		if (kind === 'edge') return { type: 'edge', edge: id, negate };
		if (kind === 'hindrance') return { type: 'hindrance', hindrance: id, negate };
		return { type: 'ab', ab: id, negate };
	}
	if (negate) throw new DslError(`only edge:, hindrance: and ab: can be negated: "${raw}"`);
	if ((m = t.match(/^rank>=([a-z]+)$/))) {
		const rank = m[1] as RankId;
		if (!RANK_IDS.includes(rank)) throw new DslError(`unknown rank "${m[1]}"`);
		return { type: 'rank', rank };
	}
	if ((m = t.match(new RegExp(`^(${ATTRIBUTE_IDS.join('|')})>=${DIE}$`)))) {
		return { type: 'attribute', attribute: m[1] as AttributeId, min: die(m, 2) };
	}
	if ((m = t.match(new RegExp(`^skill:(${ID})>=${DIE}$`)))) {
		return { type: 'skill', skill: m[1]!, min: die(m, 2) };
	}
	if ((m = t.match(new RegExp(`^arcane>=${DIE}$`)))) return { type: 'arcane', min: die(m, 1) };
	if ((m = t.match(new RegExp(`^power:(${ID})$`)))) return { type: 'power', power: m[1]! };
	if (t === 'wildcard') return { type: 'wildcard' };
	throw new DslError(`cannot parse requirement "${raw}"`);
}

export function parseRequirement(source: string): Requirement {
	// gm: text may itself contain "|", so it is only allowed as a whole string.
	if (source.trim().startsWith('gm:')) return { source, anyOf: [parseAtom(source)] };
	const parts = source.split('|');
	if (parts.some((p) => !p.trim())) throw new DslError(`empty alternative in "${source}"`);
	return { source, anyOf: parts.map(parseAtom) };
}

export function parseEffect(source: string): Effect {
	const s = source.trim();
	let m: RegExpMatchArray | null;
	if ((m = s.match(/^([a-z]+) ([+-]\d+)$/))) {
		const stat = m[1] as EffectStat;
		if (!EFFECT_STATS.includes(stat)) throw new DslError(`unknown stat "${m[1]}" in "${source}"`);
		return { type: 'stat', stat, value: Number(m[2]) };
	}
	if ((m = s.match(new RegExp(`^(step|bonus):(${ID}|@) ([+-]\\d+)$`)))) {
		return { type: m[1] as 'step' | 'bonus', trait: m[2]!, value: Number(m[3]) };
	}
	throw new DslError(`cannot parse effect "${source}"`);
}

/** Every id a requirement refers to, with the kind it must have, for resolution checks. */
export function requirementRefs(r: Requirement): { kind: string; id: string }[] {
	const refs: { kind: string; id: string }[] = [];
	for (const a of r.anyOf) {
		if (a.type === 'skill') refs.push({ kind: 'skill', id: a.skill });
		else if (a.type === 'edge') refs.push({ kind: 'edge', id: a.edge });
		else if (a.type === 'hindrance') refs.push({ kind: 'hindrance', id: a.hindrance });
		else if (a.type === 'ab' && a.ab !== 'any') refs.push({ kind: 'arcane-background', id: a.ab });
		else if (a.type === 'power') refs.push({ kind: 'power', id: a.power });
	}
	return refs;
}

/** Ids an effect refers to: a step or bonus names an attribute or a skill. */
export function effectRefs(e: Effect): { kind: string; id: string }[] {
	if (e.type === 'stat' || e.trait === '@') return [];
	return [
		{
			kind: (ATTRIBUTE_IDS as readonly string[]).includes(e.trait) ? 'attribute' : 'skill',
			id: e.trait
		}
	];
}
