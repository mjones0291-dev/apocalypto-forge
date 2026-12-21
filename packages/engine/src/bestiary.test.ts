/**
 * The Section 24 bestiary. Each profile's `printed` figures are copied from the reference (or the
 * book it cites), and the engine must give the same ones from the attributes, skills and abilities.
 * Where the reference and the rules disagree, `differs` says what the rules give.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CompiledRuleset } from '@sw-char/data';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
	abilityText,
	applyChange,
	blankSheet,
	CharacterDoc,
	compactStatBlock,
	evaluate,
	formatToughness,
	formatTrait,
	ProfileFile,
	resolveProfiles,
	Rules,
	sheetOptions,
	statBlock
} from './index.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(here, '..', 'fixtures', 'bestiary');
const rules = new Rules(
	JSON.parse(
		readFileSync(
			path.join(here, '..', '..', 'data', 'compiled', 'apocalypto-2046-v2.gm.json'),
			'utf8'
		)
	) as CompiledRuleset
);
const files = readdirSync(DIR).map((f) =>
	ProfileFile.parse(parse(readFileSync(path.join(DIR, f), 'utf8')))
);
const profiles = resolveProfiles(files, rules.ruleset.id);
const find = (id: string) => profiles.find((p) => p.id === id)!.doc;

describe('Section 24 profiles', () => {
	for (const p of profiles) {
		it(`${p.group}: ${p.name}`, () => {
			const ev = evaluate(p.doc, rules);
			const d = ev.derived;
			const printed = p.profile.printed ?? {};
			// Glory Winter's Toughness is kept as her sheet has it, by the GM's ruling.
			const kept = p.doc.overrides.find((o) => o.stat === 'toughness');
			const got: Record<string, unknown> = {
				pace: d.pace,
				parry: d.parry,
				toughness: kept ? String(kept.value) : formatToughness(d),
				fear: d.fear,
				runningDie: formatTrait(d.runningDie)
			};
			for (const [k, v] of Object.entries({ ...printed, ...p.profile.differs }))
				expect(got[k], k).toEqual(v);
			// A profile with a whole stat line also prints Fear when it causes it.
			if (printed.pace !== undefined) expect(got.fear).toEqual(printed.fear);
			expect(ev.issues.filter((i) => i.severity === 'warning').map((i) => i.code)).toEqual(
				p.profile.warnings
			);
			expect(ev.issues.filter((i) => ['error', 'approval'].includes(i.severity))).toEqual([]);
			if (p.profile.compact)
				expect(compactStatBlock({ ...p.doc, gear: [] }, ev, rules)).toBe(p.profile.compact);
		});
	}

	it('names only real differences', () => {
		for (const p of profiles)
			for (const [k, v] of Object.entries(p.profile.differs ?? {}))
				expect(p.profile.printed?.[k as 'pace'], `${p.id} ${k}`).not.toEqual(v);
	});
});

describe('a creature', () => {
	const build = (doc: CharacterDoc) => {
		if (doc.build.mode !== 'sheet') throw new Error('not a sheet');
		return doc.build;
	};
	const toughness = (doc: CharacterDoc) => formatToughness(evaluate(doc, rules).derived);

	it('gains and loses Toughness with its abilities', () => {
		const wolf = find('wolf');
		expect(toughness(wolf)).toBe('4');
		expect(toughness(applyChange(wolf, { abilities: [{ id: 'undead' }] }))).toBe('6');
		// A new Size takes the old one's place.
		expect(toughness(applyChange(wolf, { abilities: [{ id: 'size', value: 4 }] }))).toBe('9');
		expect(toughness(applyChange(wolf, { drop: ['size'] }))).toBe('5');
		expect(toughness(applyChange(wolf, { abilities: [{ id: 'natural-armor', value: 2 }] }))).toBe(
			'6 (2)'
		);
	});

	it('loses an attribute bonus when given a new die', () => {
		const bear = applyChange(find('bear'), { attributes: { strength: 8 } });
		expect(build(bear)).toMatchObject({ attributes: { strength: 8 } });
		expect(build(bear).attributeBonus).toBeUndefined();
	});

	it('prints its abilities, animal Smarts and no Rank', () => {
		const doc = find('white-beast');
		const lines = statBlock(doc, evaluate(doc, rules), rules).lines;
		const text = (key: string) => lines.find((l) => l.key === key)?.text;
		expect(text('rank')).toBe('**Wild Card**.');
		expect(text('attributes')).toBe(
			'**Attributes:** Agility d10, Smarts d4 (A), Spirit d12, Strength d10, Vigor d12.'
		);
		expect(text('abilities')).toBe(
			'**Special Abilities:** Bite/Claws (Str+d8); Armor +1; Size −1; Fear −1; Fearless; Hardy; *Pin:* a raise on its attack holds the victim until a raise on an opposed Strength roll.'
		);
	});

	it('prints in one paragraph', () => {
		const doc = find('hybrid');
		expect(compactStatBlock({ ...doc, gear: [] }, evaluate(doc, rules), rules)).toMatch(
			/^\*\*Hybrid \(Extra\)\.\*\* d8\/d4\/d4\/d10\/d6\. .* Pace 4; Parry 6; Toughness 10 \(3\)\. Abilities: Fear −1; Fearless; Undead; Weakness \(Head\); /
		);
	});

	it('tells what it has learned in Advances', () => {
		const doc = find('werewolf-wolfpack-edges');
		expect(statBlock(doc, evaluate(doc, rules), rules).lines[0]!.text).toBe(
			'**Extra**, with 2 Advances.'
		);
	});

	it('is free-form, but for what the ruleset lacks and numbers that do not add up', () => {
		const doc = applyChange(blankSheet('Test', rules.ruleset.id), {
			skills: [
				{ id: 'fighting', die: 12, bonus: 6, specializations: [] },
				{ id: 'sonar', die: 8, name: 'Sonar', specializations: [] },
				{ id: 'nonsense', die: 8, specializations: [] }
			],
			edges: [{ id: 'improved-frenzy' }, { id: 'agent' }],
			abilities: [{ id: 'size' }, { id: 'fear' }],
			overrides: [{ stat: 'parry', value: 4, reason: 'test' }]
		});
		const codes = evaluate(doc, rules).issues.map((i) => `${i.severity}:${i.code}`);
		expect(codes.sort()).toEqual([
			'warning:banned',
			'warning:no-value',
			'warning:override',
			'warning:unknown'
		]);
	});

	it('shows the same breaks as warnings on an NPC, and refuses them on a player character', () => {
		const wolf = { ...find('werewolf') };
		const codes = (kind: 'npc' | 'pc', severity: string) =>
			evaluate({ ...wolf, kind }, rules)
				.issues.filter((i) => i.severity === severity)
				.map((i) => i.code);
		expect(codes('npc', 'warning')).toEqual(
			expect.arrayContaining(['above-d12', 'creature-only', 'requirement'])
		);
		expect(codes('pc', 'error')).toEqual(
			expect.arrayContaining(['above-d12', 'creature-only', 'pc-abilities', 'pc-sheet'])
		);
	});

	it('names its abilities with their numbers and words', () => {
		expect(abilityText({ id: 'natural-armor', value: 4 }, rules)).toBe('Armor +4');
		expect(abilityText({ id: 'fear' }, rules)).toBe('Fear');
		expect(abilityText({ id: 'fear', value: 0 }, rules)).toBe('Fear');
		expect(abilityText({ id: 'flight', value: 24 }, rules)).toBe('Flight (Pace 24)');
		expect(abilityText({ id: 'weakness', text: '$& Iron' }, rules)).toBe('Weakness ($& Iron)');
		expect(abilityText({ name: 'Pin' }, rules)).toBe('Pin');
	});
});

describe('Black Magic', () => {
	it('has the powers and Power Points the GM gives it', () => {
		const doc = find('blood-regulator');
		const ev = evaluate(doc, rules);
		expect(ev.issues.map((i) => i.code)).not.toContain('override');
		expect(statBlock(doc, ev, rules).lines.find((l) => l.key === 'powers')!.text).toBe(
			'**Powers:** Arcane Background (Black Magic), Spellcasting, **20 Power Points**. *Corpse sense*, *curse*, *deflection*, *disguise*, *fear*, *puppet*, *summon demon*, *zombie*.'
		);
	});
});

describe('options on a finished sheet', () => {
	const status = (doc: CharacterDoc, id: string) =>
		sheetOptions(doc, rules)!
			.edges()
			.find((o) => o.id === id)!;

	it('lets an NPC break a rule, saying which', () => {
		const levy = find('covenant-levy');
		expect(status(levy, 'command')).toMatchObject({ status: 'breaks' });
		expect(status(levy, 'command').reasons.join(' ')).toMatch(/Smarts d6/);
		expect(status(find('covenant-regular'), 'command').status).toBe('ok');
	});

	it('lets a creature take anything', () => {
		const all = sheetOptions(find('bull'), rules)!.edges();
		expect(all.every((o) => o.status === 'ok')).toBe(true);
	});

	it('is for sheets only', () => {
		const ledger = CharacterDoc.parse({
			...find('raider'),
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 4, smarts: 4, spirit: 4, strength: 4, vigor: 4 },
					coreSkill: 'driving',
					skills: []
				}
			}
		});
		expect(sheetOptions(ledger, rules)).toBeUndefined();
		expect(() => applyChange(ledger, {})).toThrow(/finished sheet/);
	});
});
