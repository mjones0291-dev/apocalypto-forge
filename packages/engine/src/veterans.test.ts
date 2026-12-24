/**
 * Golden tests. The veterans, built from creation through their Advances, must reproduce the
 * sheets the GM approved in December 2026, which follow the players' own on Roll20; and the same
 * six as Section 16 has them, the sheet and Build line it prints (with confirmed errata).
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
const FIXTURES = path.join(here, '..', 'fixtures');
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

function load(dir: string, file: string) {
	const raw = parse(readFileSync(path.join(FIXTURES, dir, file), 'utf8')) as {
		character: unknown;
		expect: Expect;
		statblock?: Record<string, string>;
	};
	return { doc: CharacterDoc.parse(raw.character), expect: raw.expect, statblock: raw.statblock };
}

/** The sheet as the fixtures write it, for a readable diff. */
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

const files = (dir: string) =>
	readdirSync(path.join(FIXTURES, dir)).filter((f) => f.endsWith('.yaml'));
const built = files('section-16');

it('has the six built characters both ways, and Hoppon', () => {
	expect(built).toHaveLength(6);
	expect(files('veterans')).toEqual([...built, 'hoppon.yaml'].sort());
});

describe.each(['veterans', 'section-16'])('%s', (dir) => {
	for (const file of built) {
		describe(file.replace('.yaml', ''), () => {
			const { doc, expect: want, statblock: wantLines } = load(dir, file);
			const ev = evaluate(doc, rules);

			it('is legal, with every GM ruling recorded', () => {
				const blocking = ev.issues.filter(
					(i) => i.severity === 'error' || i.severity === 'approval'
				);
				expect(blocking).toEqual([]);
				expect(ev.ok).toBe(true);
			});

			it('reproduces the sheet and Build line', () => {
				expect(sheet(ev)).toEqual(want);
			});

			it('prints the entry, line for line', () => {
				const lines = statBlock(doc, ev, rules).lines;
				// Neither the reference nor the players' sheets work out the load: that is tested below.
				const printed = lines
					.filter((l) => l.key !== 'burden')
					.map((l) => [l.key, l.text.replace(/\d+ \((\d+) unburdened\)/, '$1')]);
				expect(Object.fromEntries(printed)).toEqual(wantLines);
			});

			it("buys another specialization at some point, but in Section 16's draft of the healer", () => {
				const further = ev.derived.skills.map((s) => Math.max(0, s.specializations.length - 1));
				const draft = dir === 'section-16' && file === 'blessed-healer.yaml';
				expect(further.reduce((a, b) => a + b, 0) > 0).toBe(!draft);
			});

			it('spends exactly its points', () => {
				const spent = ev.issues.filter((i) =>
					['attribute-points', 'skill-points', 'creation-edges', 'skill-advance'].includes(i.code)
				);
				expect(spent).toEqual([]);
				// "N skill points in all": creation, Hindrance points and 2 per skill Advance.
				expect(ev.derived.skillPoints).toBe(ev.build!.skillPointsSpent);
			});

			if (dir === 'veterans')
				it('raises two skills with every skill Advance, never one past its attribute', () => {
					if (doc.build.mode !== 'ledger') throw new Error('not a ledger');
					for (const a of doc.build.advances) if ('skills' in a) expect(a.skills).toHaveLength(2);
				});
		});
	}
});

describe('Hoppon, as her sheet stands', () => {
	const { doc, expect: want } = load('veterans', 'hoppon.yaml');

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

it('finds what the veterans carry and wear too much for them', () => {
	const burdens = files('veterans').map((f) => {
		const { doc } = load('veterans', f);
		return [f.replace('.yaml', ''), statBlock(doc, evaluate(doc, rules), rules)] as const;
	});
	const said = burdens.flatMap(([id, b]) => {
		const line = b.lines.find((l) => l.key === 'burden');
		return line ? [[id, line.text]] : [];
	});
	expect(Object.fromEntries(said)).toEqual({
		'anathema-vice':
			'**Burden:** Encumbered: 40.5 lb of 40. −2 to Pace, running, Agility and its skills, and Vigor against Fatigue.',
		'sven-gheit-martel':
			'**Burden:** Encumbered: 73.5 lb of 60. −2 to Pace, running, Agility and its skills, and Vigor against Fatigue.'
	});
});
