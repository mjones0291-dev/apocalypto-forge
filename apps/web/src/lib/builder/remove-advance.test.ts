import { CharacterDoc, evaluate, type Advance } from '@sw-char/engine';
import { describe, expect, it } from 'vitest';
import { rules } from '#lib/server/ruleset.ts';
import { problemsFromRemoving } from './remove-advance.ts';

const build = (advances: Advance[], more: object = {}) =>
	CharacterDoc.parse({
		schema: 1,
		ruleset: 'apocalypto-2046-v2',
		name: 'Test',
		kind: 'pc',
		wildCard: true,
		targetAdvances: advances.length,
		...more,
		build: {
			mode: 'ledger',
			creation: {
				attributes: { agility: 8, smarts: 4, spirit: 6, strength: 6, vigor: 6 },
				coreSkill: 'riding',
				skills: [
					{ id: 'shooting', die: 8, specializations: ['Long Gun, Manual'] },
					{ id: 'fighting', die: 6, specializations: ['Unarmed'] }
				]
			},
			advances
		}
	});
const shoot: Advance[] = [
	{ attribute: 'vigor' },
	{ skills: ['athletics', 'stealth'] },
	{ edge: 'brawny' },
	{ edge: 'marksman' }
];
const removing = (advances: Advance[], n: number, more?: object) =>
	problemsFromRemoving(build(advances, more), n, rules).map((x) => [x.at, x.message]);

describe('problems from removing an Advance', () => {
	it('names an Edge the shift drops below its Rank', () => {
		expect(evaluate(build(shoot), rules).ok).toBe(true);
		expect(removing(shoot, 2)).toEqual([['Advance 3', expect.stringMatching(/Marksman needs/)]]);
	});

	it('finds none in taking out the last, or one nothing rests on', () => {
		expect(removing(shoot, 4)).toEqual([]);
		expect(removing(shoot.slice(0, 3), 1)).toEqual([]);
	});

	it('names a second attribute raise pushed into one Rank', () => {
		const two: Advance[] = [...shoot.slice(0, 3), { attribute: 'smarts' }];
		expect(evaluate(build(two), rules).ok).toBe(true);
		expect(removing(two, 2)).toEqual([
			['Advance 3', expect.stringMatching(/Advance 1 already raised Vigor/)]
		]);
	});

	it('leaves out problems the build already has, though their numbers move', () => {
		const early: Advance[] = [shoot[1]!, { edge: 'marksman' }, { edge: 'brawny' }];
		expect(evaluate(build(early), rules).ok).toBe(false);
		expect(removing(early, 1)).toEqual([]);
		// Nor the Advances over the level: taking one out cannot add to those.
		expect(removing(shoot, 4, { targetAdvances: 1 })).toEqual([]);
	});

	it('warns for an NPC too', () => {
		expect(removing(shoot, 2, { kind: 'npc' })).toHaveLength(1);
	});
});
