import { describe, expect, it } from 'vitest';
import { DslError, parseEffect, parseRequirement, requirementRefs } from './dsl.ts';

describe('requirements DSL', () => {
	it('parses rank, attribute, skill and arcane tests', () => {
		expect(parseRequirement('rank>=veteran').anyOf).toEqual([{ type: 'rank', rank: 'veteran' }]);
		expect(parseRequirement('agility>=d8').anyOf[0]).toEqual({
			type: 'attribute',
			attribute: 'agility',
			min: { die: 8, bonus: 0 }
		});
		expect(parseRequirement('skill:fighting>=d12+1').anyOf[0]).toMatchObject({
			skill: 'fighting',
			min: { die: 12, bonus: 1 }
		});
		expect(parseRequirement('arcane>=d8').anyOf[0]).toMatchObject({ type: 'arcane' });
	});

	it('parses alternatives and negation', () => {
		const r = parseRequirement('ab:shaman | ab:witch');
		expect(r.anyOf).toHaveLength(2);
		expect(parseRequirement('!edge:harrowed').anyOf[0]).toMatchObject({
			type: 'edge',
			negate: true
		});
	});

	it('keeps a gm: condition whole, bars and all', () => {
		expect(parseRequirement('gm:a Sixth Republic surgeon | approval').anyOf).toEqual([
			{ type: 'gm', text: 'a Sixth Republic surgeon | approval' }
		]);
	});

	it('lists the ids a requirement refers to', () => {
		const refs = requirementRefs(parseRequirement('skill:shooting>=d8 | edge:marksman | ab:any'));
		expect(refs).toEqual([
			{ kind: 'skill', id: 'shooting' },
			{ kind: 'edge', id: 'marksman' }
		]);
	});

	it('rejects what it cannot read', () => {
		for (const bad of [
			'rank>=Veteran',
			'agility>=d7',
			'edge:Marksman',
			'!rank>=novice',
			'a|',
			'gm:'
		]) {
			expect(() => parseRequirement(bad), bad).toThrow(DslError);
		}
	});
});

describe('effects DSL', () => {
	it('parses stats, steps and bonuses', () => {
		expect(parseEffect('parry +1')).toEqual({ type: 'stat', stat: 'parry', value: 1 });
		expect(parseEffect('pace -1')).toEqual({ type: 'stat', stat: 'pace', value: -1 });
		expect(parseEffect('smartsskillpoints +5')).toEqual({
			type: 'stat',
			stat: 'smartsskillpoints',
			value: 5
		});
		expect(parseEffect('step:agility +1')).toEqual({ type: 'step', trait: 'agility', value: 1 });
		expect(parseEffect('bonus:shooting +1')).toEqual({
			type: 'bonus',
			trait: 'shooting',
			value: 1
		});
	});

	it('rejects unknown stats and loose text', () => {
		expect(() => parseEffect('notice +2')).toThrow(DslError);
		expect(() => parseEffect('+2 to Notice rolls')).toThrow(DslError);
	});
});
