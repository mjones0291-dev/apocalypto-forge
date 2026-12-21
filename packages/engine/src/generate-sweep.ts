/**
 * The property test behind the random generator: a thousand seeds of every archetype at every Rank,
 * each checked by the same evaluation a saved character gets. It is split over the four
 * `generate-sweep-*.test.ts` files so that they run at the same time.
 */
import { describe, expect, it } from 'vitest';
import { isPerson, type PersonArchetype, type ProfileArchetype } from './archetype.ts';
import type { CharacterDoc } from './character.ts';
import { evaluate } from './evaluate.ts';
import { generate, leastAdvances } from './generate.ts';
import type { Rules } from './rules.ts';
import { testData, testRules } from './test-data.ts';

const SEEDS = 1000;
const SHARDS = 4;
/** One level in each Rank, and one well past the 18 Advances the campaign's veterans have. */
const LEVELS = [0, 4, 8, 12, 16, 24];

/** Everything wrong with a character: a finished one has nothing here. */
export function faults(doc: CharacterDoc, rules: Rules): string[] {
	return evaluate(doc, rules)
		.issues.filter((i) => i.severity !== 'info' || i.code.startsWith('open'))
		.map((i) => `${i.severity} ${i.code}: ${i.message}`);
}

/** The character as it stood after `n` Advances. */
function asOf(doc: CharacterDoc, n: number): CharacterDoc {
	if (doc.build.mode !== 'ledger') throw new Error('Only a ledger can be wound back.');
	return {
		...doc,
		targetAdvances: n,
		build: { ...doc.build, advances: doc.build.advances.slice(0, n) }
	};
}

export function sweep(shard: number): void {
	const data = testData();
	const player = testRules('player');
	const mine = [...data.archetypes.people, ...data.archetypes.profiles].filter(
		(_, i) => i % SHARDS === shard
	);

	function person(a: PersonArchetype, seed: string, i: number): string[] {
		const kind = i % 2 ? 'npc' : 'pc';
		const top = LEVELS.at(-1)!;
		const { doc } = generate(a, seed, { advances: top, kind }, data);
		if (doc.build.mode !== 'ledger' || doc.build.advances.length !== top) return ['level'];
		// A player's character must stand under the player's ruleset, which has no GM items at all.
		const rules = kind === 'pc' && !a.gm ? player : data.rules;
		// `judge` softens errors for an NPC to warnings, and those count here too.
		return LEVELS.flatMap((n) => faults(asOf(doc, n), rules).map((f) => `at ${n}: ${f}`));
	}

	function creature(a: ProfileArchetype, seed: string): string[] {
		const base = data.profiles.find((p) => p.id === a.profile)!;
		const least = leastAdvances(a, data);
		const known = new Set(faults(base.doc, data.rules));
		return LEVELS.filter((n) => n >= least).flatMap((advances) => {
			const { doc } = generate(a, seed, { advances }, data);
			if (doc.build.mode !== 'sheet' || doc.build.advances !== advances) return ['level'];
			return faults(doc, data.rules)
				.filter((f) => !known.has(f))
				.map((f) => `at ${advances}: ${f}`);
		});
	}

	describe(`${SEEDS} seeds at every Rank`, () => {
		for (const a of mine)
			it(a.id, { timeout: 120_000 }, () => {
				const bad: string[] = [];
				for (let i = 0; i < SEEDS && bad.length < 5; i++) {
					const seed = `sweep ${i}`;
					const found = isPerson(a) ? person(a, seed, i) : creature(a, seed);
					bad.push(...found.map((f) => `seed "${seed}" ${f}`));
				}
				expect(bad).toEqual([]);
			});
	});
}
