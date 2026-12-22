/** What the builder offers at each step is exactly what the evaluator accepts there. */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CompiledRuleset } from '@sw-char/data';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
	Advance,
	CharacterDoc,
	describeRequirement,
	evaluate,
	Rules,
	stepOptions,
	type OptionStatus
} from './index.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(here, '..', 'fixtures');
const rules = new Rules(
	JSON.parse(
		readFileSync(
			path.join(here, '..', '..', 'data', 'compiled', 'apocalypto-2046-v2.gm.json'),
			'utf8'
		)
	) as CompiledRuleset
);
/** By default a veteran as Section 16 built it, most of them with two Advances open. */
const load = (name: string, dir = 'section-16') => {
	const raw = parse(readFileSync(path.join(FIXTURES, dir, `${name}.yaml`), 'utf8')) as {
		character: unknown;
		suggested?: unknown[];
	};
	return {
		doc: CharacterDoc.parse(raw.character),
		suggested: (raw.suggested ?? []).map((a) => Advance.parse(a))
	};
};
const all = ['section-16', 'veterans'].flatMap((dir) =>
	readdirSync(path.join(FIXTURES, dir))
		.map((f) => f.replace('.yaml', ''))
		.filter((n) => n !== 'hoppon')
		.map((name) => ({ dir, name }))
);

/** The status the evaluator gives an Advance appended to the character. */
function verdict(doc: CharacterDoc, adv: Advance): OptionStatus {
	if (doc.build.mode !== 'ledger') throw new Error('ledger only');
	const n = doc.build.advances.length + 1;
	const next: CharacterDoc = {
		...doc,
		targetAdvances: 40,
		build: { ...doc.build, advances: [...doc.build.advances, adv] }
	};
	const at = evaluate(next, rules).issues.filter((i) => i.at === `Advance ${n}`);
	return at.some((i) => i.severity === 'error')
		? 'blocked'
		: at.some((i) => i.severity === 'approval')
			? 'gm'
			: 'ok';
}

describe('options agree with the evaluator', () => {
	for (const { dir, name } of all)
		it(`${name} (${dir})`, () => {
			const { doc } = load(name, dir);
			const next = stepOptions(doc, rules).at(-1)!;
			for (const o of next.edges())
				expect([o.id, o.status]).toEqual([o.id, verdict(doc, { edge: o.id })]);
			for (const o of next.attributes())
				expect([o.id, o.status]).toEqual([o.id, verdict(doc, { attribute: o.id as 'agility' })]);
			for (const o of next.skills())
				if (typeof o.raise === 'string' || o.raise.specialization !== '')
					expect([o.raise, o.status]).toEqual([o.raise, verdict(doc, { skills: [o.raise] })]);
		});

	it('steps through creation, each Advance and the next open one', () => {
		const steps = stepOptions(load('don-wulf').doc, rules);
		expect(steps.map((s) => s.n)).toEqual([...Array(18).keys()]);
		// Advance 13 is Brawler: before it he has Vigor d8 and not yet the Edge.
		expect(steps[13]!.state.attributes.vigor).toBe(8);
		expect(steps[13]!.state.edges.some((e) => e.id === 'brawler')).toBe(false);
	});
});

describe('option details', () => {
	const { doc } = load('don-wulf');
	const next = stepOptions(doc, rules).at(-1)!;

	it('says why an Edge is blocked, in words', () => {
		const o = next.edges().find((e) => e.id === 'arcane-background')!;
		expect(o.status).toBe('ok');
		const holy = next.edges().find((e) => e.id === 'holy-unholy-warrior')!;
		expect(holy.reasons.join(' ')).toMatch(
			/needs Arcane Background \(Blessed\) or Arcane Background \(Shaman\) or/
		);
		expect(describeRequirement('rank>=seasoned', rules)).toBe('Seasoned Rank');
	});

	it('judges a creation Edge after the ones before it', () => {
		const creation = stepOptions(load('anathema-vice').doc, rules)[0]!;
		const i = creation.state.edges.findIndex((e) => e.id === 'arcane-background');
		const again = creation.choices('arcane-background')!;
		expect(again.every((o) => o.status === 'blocked')).toBe(true);
		const own = creation.creationEdge(i).choices('arcane-background')!;
		expect(own.some((o) => o.status === 'ok')).toBe(true);
	});

	it('offers Professional only in a Trait at d12', () => {
		const ok = next.choices('professional')!.filter((o) => o.status === 'ok');
		expect(ok.map((o) => o.id)).toEqual(['shooting']);
	});

	it('prices a second skill raise beside the first', () => {
		// Stealth d6 is below Agility d8: 1 point, leaving 1 for another low raise.
		const second = next.skills(['stealth']);
		expect(second.find((o) => o.raise === 'driving')).toMatchObject({ status: 'ok', cost: 1 });
		expect(second.find((o) => o.raise === 'fighting')).toMatchObject({
			status: 'blocked',
			cost: 2
		});
		expect(second.find((o) => o.raise === 'stealth')!.status).toBe('blocked');
	});

	it("lists a background's powers, and the GM's as needing agreement", () => {
		const lars = load('lars-jorgenson').doc;
		const at10 = stepOptions(lars, rules)[10]!;
		const powers = at10.powers({ id: 'new-powers' });
		const status = (id: string) => powers.find((p) => p.id === id)?.status;
		expect(at10.powerSlots({ id: 'new-powers' })).toBe(2);
		expect(status('deflection')).toBe('ok');
		expect(status('empathy')).toBe('blocked'); // already known
		expect(status('scrying')).toBe('gm');
		expect(status('invisibility')).toBeUndefined(); // not on the Shaman list
	});
});

describe('the natural picks', () => {
	it('are all real choices, and each veteran with open Advances has a legal one', () => {
		for (const { dir, name } of all) {
			const { doc, suggested } = load(name, dir);
			if (!suggested.length) continue;
			const next = stepOptions(doc, rules).at(-1)!;
			const status = suggested.map((a) => next.advance(a).status);
			expect([name, status.includes('ok')]).toEqual([name, true]);
			for (const a of suggested) if ('edge' in a) expect(rules.get('edge', a.edge)).toBeDefined();
		}
	});
});

describe('limits', () => {
	it('stops a player character at the Advances it has', () => {
		const { doc } = load('lars-jorgenson');
		if (doc.build.mode !== 'ledger') return;
		const build = { ...doc.build, advances: [...doc.build.advances, { edge: 'dodge' }] };
		const codes = evaluate({ ...doc, build }, rules).issues.map((i) => i.code);
		expect(codes).toContain('too-many-advances');
	});

	it('refuses a Hindrance the build rules out', () => {
		const { doc } = load('waylon-hamrick');
		if (doc.build.mode !== 'ledger') return;
		// Slow cannot go with Fleet-Footed.
		const creation = { ...doc.build.creation, hindrances: [{ id: 'slow', major: false }] };
		const issues = evaluate({ ...doc, build: { ...doc.build, creation } }, rules).issues;
		expect(issues.find((i) => i.ref === 'edge:fleet-footed')?.message).toBe(
			'Slow cannot go with Fleet-Footed.'
		);
	});
});

describe('what a Hindrance rules out', () => {
	it('blocks the Edge where it is chosen', () => {
		const { doc } = load('don-wulf');
		if (doc.build.mode !== 'ledger') return;
		doc.build.creation.hindrances.push({ id: 'bad-luck' });
		const luck = stepOptions(doc, rules)
			.at(-1)!
			.edges()
			.find((e) => e.id === 'luck')!;
		expect(luck).toMatchObject({
			status: 'blocked',
			reasons: ['Bad Luck cannot go with Luck.']
		});
		expect(verdict(doc, { edge: 'luck' })).toBe('blocked');
	});
});

describe('the suggested picks', () => {
	it('bring only powers the veteran may learn, with or without asking the GM', () => {
		for (const { dir, name } of all) {
			const { doc, suggested } = load(name, dir);
			const next = stepOptions(doc, rules).at(-1)!;
			for (const a of suggested)
				if ('edge' in a && a.powers?.length)
					expect([name, a.powers, next.advance(a).status]).toEqual([
						name,
						a.powers,
						a.powers.includes('seance') ? 'gm' : 'ok'
					]);
		}
	});
});
