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

/** Section 16's characters, as the golden tests have them. */
export function testVeterans(): CharacterDoc[] {
	return read('../fixtures/veterans/').map((v) =>
		CharacterDoc.parse((v as { character: unknown }).character)
	);
}
