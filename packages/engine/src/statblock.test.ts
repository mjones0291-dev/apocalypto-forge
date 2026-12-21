/** The stat-block renderer: Section 24's compact form, and the plain-text and Markdown wrappers. */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CompiledRuleset } from '@sw-char/data';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
	CharacterDoc,
	compactStatBlock,
	evaluate,
	Rules,
	statBlock,
	toMarkdown,
	toText
} from './index.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const rules = new Rules(
	JSON.parse(
		readFileSync(
			path.join(here, '..', '..', 'data', 'compiled', 'apocalypto-2046-v2.gm.json'),
			'utf8'
		)
	) as CompiledRuleset
);
const load = (dir: string, file: string) =>
	parse(readFileSync(path.join(here, '..', 'fixtures', dir, file), 'utf8')) as {
		character: unknown;
		compact?: string;
		warnings?: string[];
	};

describe('Section 24 compact form', () => {
	const dir = 'bestiary';
	for (const file of readdirSync(path.join(here, '..', 'fixtures', dir))) {
		it(file.replace('.yaml', ''), () => {
			const raw = load(dir, file);
			const doc = CharacterDoc.parse(raw.character);
			const ev = evaluate(doc, rules);
			// An NPC's errors are warnings: name every one the sheet raises.
			expect(ev.issues.filter((i) => i.severity === 'warning').map((i) => i.code)).toEqual(
				raw.warnings ?? []
			);
			expect(compactStatBlock(doc, ev, rules)).toBe(raw.compact);
		});
	}
});

describe('output', () => {
	const doc = CharacterDoc.parse(load('veterans', 'sven-gheit-martel.yaml').character);
	const block = statBlock(doc, evaluate(doc, rules), rules);

	it('prints Markdown with the name as a heading', () => {
		const md = toMarkdown(block);
		expect(md.startsWith('### Sven-Gheit Martel\n\n**Legendary**')).toBe(true);
		expect(md).toContain('\n\n**Edges:** Arcane Background (Blessed)');
	});

	it('prints plain text without the Markdown marks', () => {
		const text = toText(toMarkdown(block));
		expect(text).not.toMatch(/[*#]/);
		expect(text).toContain(
			'Powers: Arcane Background (Blessed), Faith, 15 Power Points. Holy symbol (a Corax raven'
		);
	});

	it('leaves out what a character has none of', () => {
		const waylon = CharacterDoc.parse(load('veterans', 'waylon-hamrick.yaml').character);
		const keys = statBlock({ ...waylon, gear: [] }, evaluate(waylon, rules), rules).lines.map(
			(l) => l.key
		);
		expect(keys).toEqual([
			'rank',
			'attributes',
			'skills',
			'combat',
			'hindrances',
			'edges',
			'build'
		]);
	});

	it('gives an NPC sheet no Build line, and its Rank from its Advances', () => {
		const hoppon = CharacterDoc.parse(load('veterans', 'hoppon.yaml').character);
		const lines = statBlock(hoppon, evaluate(hoppon, rules), rules).lines;
		expect(lines[0]!.text).toBe('**Veteran** (10 Advances). Wild Card.');
		expect(lines.map((l) => l.key)).not.toContain('build');
	});
});

describe('worn armor on the Toughness line', () => {
	const don = CharacterDoc.parse(load('veterans', 'don-wulf.yaml').character);
	const toughness = (armor: CharacterDoc['worn']['armor']) => {
		const doc: CharacterDoc = { ...don, worn: { armor } };
		const combat = statBlock(doc, evaluate(doc, rules), rules).lines.find(
			(l) => l.key === 'combat'
		)!;
		return combat.text.split('**Toughness** ')[1];
	};

	it('names both layers that count, best first', () => {
		expect(toughness(['thick-leather-jacket', 'kevlar-vest', 'ceramic-inserts'])).toBe(
			'15 (5) in ceramic inserts and a thick leather jacket.'
		);
	});

	it('leaves out armor that adds nothing to the torso', () => {
		expect(toughness(['kevlar-vest', 'leather-jacket', 'kevlar-helmet'])).toBe(
			'12 (2) in a Kevlar vest.'
		);
		expect(toughness(['kevlar-helmet'])).toBe('10.');
	});
});

describe('overrides', () => {
	const hoppon = CharacterDoc.parse(load('veterans', 'hoppon.yaml').character);
	const ev = evaluate(hoppon, rules);

	it('prints the stated value, with what the rules give', () => {
		const powers = statBlock(hoppon, ev, rules).lines.find((l) => l.key === 'powers')!;
		expect(powers.text).toContain('**25 Power Points** (20 by the rules).');
		expect(compactStatBlock(hoppon, ev, rules)).toContain(
			'(Spellcasting, 25 PP (20 by the rules))'
		);
	});

	it('prints an overridden Toughness with its armor', () => {
		const doc: CharacterDoc = {
			...hoppon,
			overrides: [{ stat: 'toughness', value: 16, reason: 'test' }]
		};
		const combat = statBlock(doc, evaluate(doc, rules), rules).lines.find(
			(l) => l.key === 'combat'
		)!;
		expect(combat.text).toBe(
			'**Pace** 5; **Parry** 2; **Toughness** 16 (6) in Republic concealable armor (14 by the rules).'
		);
	});
});

describe('the Rank line of an unfinished character', () => {
	it('gives the Rank reached, not the one it is built to', () => {
		const doc = CharacterDoc.parse(load('veterans', 'don-wulf.yaml').character);
		if (doc.build.mode !== 'ledger') return;
		doc.build.advances = doc.build.advances.slice(0, 3);
		delete doc.setAdvances;
		expect(toMarkdown(statBlock(doc, evaluate(doc, rules), rules))).toMatch(
			/^.*\*\*Novice\*\* \(3 of 18 Advances taken\)/m
		);
	});
});
