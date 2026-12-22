/** For the tests: the GM's ruleset, the bestiary and the archetypes, read from the repo. */
import { readdirSync, readFileSync } from 'node:fs';
import type { CompiledRuleset } from '@sw-char/data';
import { parse } from 'yaml';
import { ArchetypeFile, loadArchetypes } from './archetype.ts';
import { CharacterDoc } from './character.ts';
import type { GeneratorData } from './generate.ts';
import { ProfileFile, resolveProfiles } from './profile.ts';
import { Rules } from './rules.ts';

const read = (dir: string) => {
	const url = new URL(dir, import.meta.url);
	return readdirSync(url)
		.filter((f) => f.endsWith('.yaml'))
		.sort()
		.map((f) => parse(readFileSync(new URL(f, url), 'utf8')) as unknown);
};

export function testRules(role: 'gm' | 'player'): Rules {
	const url = new URL(`../../data/compiled/apocalypto-2046-v2.${role}.json`, import.meta.url);
	return new Rules(JSON.parse(readFileSync(url, 'utf8')) as CompiledRuleset);
}

export function testData(): GeneratorData {
	const rules = testRules('gm');
	return {
		rules,
		archetypes: loadArchetypes(read('../../data/archetypes/').map((f) => ArchetypeFile.parse(f))),
		profiles: resolveProfiles(
			read('../fixtures/bestiary/').map((f) => ProfileFile.parse(f)),
			rules.ruleset.id
		)
	};
}

/** The veterans as the app offers them, and Hoppon. */
export function testVeterans(): CharacterDoc[] {
	return read('../fixtures/veterans/').map((v) =>
		CharacterDoc.parse((v as { character: unknown }).character)
	);
}

/**
 * A veteran as Section 16 built it, which the app offered until 22 December 2026. The tests of the
 * rules start from these: legal characters, most with two Advances still open.
 */
export function testSection16(id: string): CharacterDoc {
	const url = new URL(`../fixtures/section-16/${id}.yaml`, import.meta.url);
	const raw = parse(readFileSync(url, 'utf8')) as { character: unknown };
	return CharacterDoc.parse(raw.character);
}
