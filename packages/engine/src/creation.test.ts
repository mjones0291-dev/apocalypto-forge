/** Hindrances that change what a character starts with (SWADE pp. 23, 24 and 28). */
import { describe, expect, it } from 'vitest';
import { CharacterDoc, creationBudget, evaluate, type Die } from './index.ts';
import { testData, testRules } from './test-data.ts';

const rules = testRules('player');

interface Made {
	attributes?: Partial<Record<'agility' | 'smarts' | 'spirit' | 'strength' | 'vigor', Die>>;
	skills?: [string, Die][];
	hindrances?: { id: string; major?: boolean }[];
	edges?: string[];
	advances?: object[];
	kind?: 'pc' | 'npc';
}

/** Five attribute points, fifteen skill points (five in Smarts skills) and the human Edge, all used. */
const ATTRIBUTES = { agility: 8, smarts: 8, spirit: 6 } as const;
const OTHER: [string, Die][] = [
	['athletics', 8],
	['fighting', 8],
	['stealth', 8],
	['persuasion', 6],
	['intimidation', 6]
];
const SMARTS: [string, Die][] = [
	['notice', 8],
	['survival', 6],
	['healing', 4]
];

function make(m: Made): CharacterDoc {
	return CharacterDoc.parse({
		schema: 1,
		ruleset: rules.ruleset.id,
		name: 'Test',
		kind: m.kind ?? 'pc',
		wildCard: true,
		build: {
			mode: 'ledger',
			creation: {
				attributes: { agility: 4, smarts: 4, spirit: 4, strength: 4, vigor: 4, ...m.attributes },
				coreSkill: 'riding',
				skills: (m.skills ?? []).map(([id, die]) => ({
					id,
					die,
					...(id === 'fighting' ? { specializations: ['Unarmed'] } : {})
				})),
				hindrances: m.hindrances ?? [],
				edges: (m.edges ?? []).map((id) => ({ id }))
			},
			advances: m.advances ?? []
		}
	});
}
const points = (m: Made) =>
	evaluate(make(m), rules)
		.issues.filter((i) =>
			['attribute-points', 'skill-points', 'creation-edges', 'included-hindrance'].includes(i.code)
		)
		.map((i) => `${i.severity} ${i.code}`);

const base: Made = { attributes: ATTRIBUTES, skills: [...OTHER, ...SMARTS], edges: ['brave'] };

describe('what a human starts with', () => {
	it('is 5 attribute points, 15 skill points and one free Edge', () => {
		expect(points(base)).toEqual([]);
		expect(points({ ...base, edges: [] })).toEqual(['warning creation-edges']);
		expect(points({ ...base, edges: ['brave', 'alertness'] })).toEqual(['error creation-edges']);
	});
});

describe('Blind', () => {
	const blind = { ...base, hindrances: [{ id: 'blind' }] };

	it('brings a second free Edge', () => {
		expect(points({ ...blind, edges: ['brave', 'alertness'] })).toEqual([]);
		expect(points(blind)).toEqual(['warning creation-edges']);
		expect(points({ ...blind, edges: ['brave', 'alertness', 'luck'] })).toEqual([
			'error creation-edges'
		]);
	});

	it('names itself in the reason', () => {
		const issue = evaluate(make(blind), rules).issues.find((i) => i.code === 'creation-edges');
		expect(issue?.message).toBe(
			'1 Edges at creation; the free human Edge, Blind and Hindrance points allow 2.'
		);
	});
});

describe('Elderly', () => {
	const elderly = { ...base, hindrances: [{ id: 'elderly' }] };

	it('brings five more skill points for Smarts skills', () => {
		expect(points(elderly)).toEqual(['warning skill-points']);
		// Five more: Healing to d8 (2) and Occult to d8 (3).
		const smarts: [string, Die][] = [
			['notice', 8],
			['survival', 6],
			['healing', 8],
			['occult', 8]
		];
		expect(points({ ...elderly, skills: [...OTHER, ...smarts] })).toEqual([]);
		expect(points({ ...base, skills: [...OTHER, ...smarts] })).toEqual(['error skill-points']);
		expect(points({ ...elderly, skills: [...OTHER, ...smarts, ['repair', 4]] })).toEqual([
			'error skill-points'
		]);
	});

	it('does not let them buy any other skill', () => {
		// Sixteen points outside Smarts, and four in it: 20 in all, but one is in the wrong place.
		const skills: [string, Die][] = [
			['athletics', 10],
			['fighting', 10],
			['stealth', 10],
			['persuasion', 6],
			['intimidation', 6],
			['notice', 8],
			['survival', 6]
		];
		const ev = evaluate(make({ ...elderly, skills }), rules);
		expect(ev.build).toMatchObject({ creationSkillPoints: 20, creationSmartsPoints: 4 });
		expect(points({ ...elderly, skills })).toEqual(['error skill-points']);
	});
});

describe('Young', () => {
	const attributes = { ...ATTRIBUTES, spirit: 4 } as const;
	// Persuasion and Intimidation d6 are past a Spirit of d4: 12 points, and Notice d6 makes 13.
	const kid: [string, Die][] = [...OTHER, ['notice', 6]];
	const young: Made = { ...base, attributes, hindrances: [{ id: 'young', major: false }] };

	it('starts with one attribute point and two skill points fewer', () => {
		expect(points({ ...base, hindrances: young.hindrances })).toEqual([
			'error attribute-points',
			'error skill-points'
		]);
		expect(points({ ...young, skills: kid })).toEqual([]);
		expect(points({ ...young, skills: [...kid, ['healing', 4]] })).toEqual(['error skill-points']);
	});

	it('starts with two fewer of each when Very Young, and Small', () => {
		const c = make({ hindrances: [{ id: 'young', major: true }] });
		if (c.build.mode !== 'ledger') throw new Error('unreachable');
		expect(creationBudget(c.build.creation, rules)).toMatchObject({ attributes: 3, skills: 13 });
		const minor = evaluate(make({ hindrances: [{ id: 'young', major: false }] }), rules).derived;
		const major = evaluate(c, rules).derived;
		expect(major.toughness).toBe(minor.toughness - 1);
	});

	it('does not count Small twice', () => {
		const both = make({ hindrances: [{ id: 'young', major: true }, { id: 'small' }] });
		const alone = make({ hindrances: [{ id: 'young', major: true }] });
		expect(evaluate(both, rules).derived.toughness).toBe(evaluate(alone, rules).derived.toughness);
		expect(points({ hindrances: [{ id: 'young', major: true }, { id: 'small' }] })).toContain(
			'error included-hindrance'
		);
		expect(points({ hindrances: [{ id: 'young', major: false }, { id: 'small' }] })).not.toContain(
			'error included-hindrance'
		);
	});
});

describe('buying a Hindrance off', () => {
	it('leaves what creation had as it was', () => {
		const doc: Made = {
			...base,
			edges: ['brave', 'alertness'],
			hindrances: [{ id: 'blind' }],
			advances: [{ hindrance: 'blind', to: 'removed' }]
		};
		expect(points(doc)).toEqual([]);
	});
});

describe('the generator', () => {
	it('has no Elderly archetype, whose further points it would not spend', () => {
		const { archetypes } = testData();
		expect(JSON.stringify(archetypes)).not.toContain('"elderly"');
	});
});
