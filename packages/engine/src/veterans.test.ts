/**
 * Golden tests: the Section 16 veterans, rebuilt from creation through their Advances, must
 * reproduce the sheet and the Build line that Section 16 prints (with confirmed errata).
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CompiledRuleset } from '@sw-char/data';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
	CharacterDoc,
	evaluate,
	formatToughness,
	formatTrait,
	Rules,
	statBlock,
	type Evaluation
} from './index.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(here, '..', 'fixtures', 'veterans');
const compiled = JSON.parse(
	readFileSync(
		path.join(here, '..', '..', 'data', 'compiled', 'apocalypto-2046-v2.gm.json'),
		'utf8'
	)
) as CompiledRuleset;
const rules = new Rules(compiled);

interface Expect {
	rank: string;
	attributes: Record<string, string>;
	skills: Record<string, string>;
	pace: number;
	runningDie: string;
	parry: number;
	parryWithShield?: number;
	toughness: string;
	powerPoints?: number;
	powers?: number;
	strain: { total: number; limit: number; max: number };
	implantPenalty: number;
	build?: {
		hindrancePoints: { total: number; attributes: number; edges: number; skills: number };
		advances: { attribute: number; edge: number; skill: number; hindrance: number };
		skillPoints: number;
	};
}

function load(file: string) {
	const raw = parse(readFileSync(path.join(FIXTURES, file), 'utf8')) as {
		character: unknown;
		expect: Expect;
		statblock?: Record<string, string>;
	};
	return { doc: CharacterDoc.parse(raw.character), expect: raw.expect, statblock: raw.statblock };
}

/** The sheet as Section 16 writes it, for a readable diff. */
function sheet(ev: Evaluation) {
	const d = ev.derived;
	return {
		rank: d.rank,
		attributes: Object.fromEntries(
			Object.entries(d.attributes).map(([k, t]) => [k, formatTrait(t)])
		),
		skills: Object.fromEntries(d.skills.map((s) => [s.id, formatTrait(s.trait)])),
		pace: d.pace,
		runningDie: formatTrait(d.runningDie),
		parry: d.parry,
		...(d.parryWithShield !== undefined ? { parryWithShield: d.parryWithShield } : {}),
		toughness: formatToughness(d),
		...(d.arcane ? { powerPoints: d.arcane.powerPoints, powers: d.arcane.powersAllowed } : {}),
		strain: { total: d.strain.total, limit: d.strain.limit, max: d.strain.max },
		implantPenalty: d.implantPenalty,
		...(ev.build
			? {
					build: {
						hindrancePoints: ev.build.hindrancePoints,
						advances: ev.build.advances,
						skillPoints: d.skillPoints
					}
				}
			: {})
	};
}

const files = readdirSync(FIXTURES).filter((f) => f.endsWith('.yaml'));

describe('Section 16 veterans', () => {
	it('has the six built characters and Hoppon', () => {
		expect(files).toHaveLength(7);
	});

	for (const file of files.filter((f) => f !== 'hoppon.yaml')) {
		describe(file.replace('.yaml', ''), () => {
			const { doc, expect: want, statblock: wantLines } = load(file);
			const ev = evaluate(doc, rules);

			it('is legal, with every GM ruling recorded', () => {
				const blocking = ev.issues.filter(
					(i) => i.severity === 'error' || i.severity === 'approval'
				);
				expect(blocking).toEqual([]);
				expect(ev.ok).toBe(true);
			});

			it('reproduces the Section 16 sheet and Build line', () => {
				expect(sheet(ev)).toEqual(want);
			});

			it('prints the Section 16 entry, line for line', () => {
				const lines = statBlock(doc, ev, rules).lines;
				expect(Object.fromEntries(lines.map((l) => [l.key, l.text]))).toEqual(wantLines);
			});

			it('has at most two specializations beyond the first of each skill', () => {
				const further = ev.derived.skills.map((s) => Math.max(0, s.specializations.length - 1));
				expect(further.reduce((a, b) => a + b, 0)).toBe(file === 'blessed-healer.yaml' ? 0 : 2);
			});

			it('spends exactly its points', () => {
				const spent = ev.issues.filter((i) =>
					['attribute-points', 'skill-points', 'creation-edges', 'skill-advance'].includes(i.code)
				);
				expect(spent).toEqual([]);
				// Section 16's "N skill points in all": creation, Hindrance points and 2 per skill Advance.
				expect(ev.derived.skillPoints).toBe(ev.build!.skillPointsSpent);
			});
		});
	}
});

describe('Hoppon, as her sheet stands', () => {
	const { doc, expect: want } = load('hoppon.yaml');

	it('reproduces her sheet, with Power Points at 20 by the rules', () => {
		expect(sheet(evaluate(doc, rules))).toEqual(want);
	});

	it('flags d12+1 Spellcasting and 25 Power Points as warnings on an NPC', () => {
		const ev = evaluate(doc, rules);
		const codes = (s: string) => ev.issues.filter((i) => i.severity === s).map((i) => i.code);
		expect(codes('error')).toEqual([]);
		expect(codes('warning')).toEqual(expect.arrayContaining(['above-d12', 'override']));
		expect(ev.issues.find((i) => i.code === 'override')?.message).toMatch(
			/25 where the rules give 20/
		);
	});

	it('makes them errors on a player character', () => {
		const ev = evaluate({ ...doc, kind: 'pc' }, rules);
		const errors = ev.issues.filter((i) => i.severity === 'error').map((i) => i.code);
		expect(errors).toEqual(expect.arrayContaining(['above-d12', 'override', 'pc-sheet']));
		expect(ev.ok).toBe(false);
	});
});
