import { evaluate, type CharacterDoc } from '@sw-char/engine';
import { describe, expect, it } from 'vitest';
import { rules } from '#lib/server/ruleset.ts';
import { veteran } from '#lib/server/veterans.ts';
import { onTheSheet } from './on-the-sheet.ts';

const wulf = veteran('don-wulf')!.doc;
const note = (id: string, change: (d: CharacterDoc) => void = () => {}) => {
	const doc = structuredClone(wulf);
	change(doc);
	return onTheSheet(evaluate(doc, rules), id, rules);
};

describe('what the sheet adds to a Trait', () => {
	it('names the implant behind it', () => {
		expect(note('shooting')).toBe('d10+1 on the sheet, with Skill Bonus (implant)');
		expect(note('strength')).toBe('d10 on the sheet, with Attribute Increase (implant)');
	});

	it('counts an implant installed twice', () => {
		const twice = note('shooting', (d) =>
			d.augmentations.push({ id: 'skill-bonus', choice: 'shooting', type: 'cyber' })
		);
		expect(twice).toBe('d10+2 on the sheet, with Skill Bonus (implant) ×2');
	});

	it('says nothing of a Trait that is only what was bought', () => {
		expect(note('notice')).toBeUndefined();
		expect(note('agility')).toBeUndefined();
		expect(note('riding')).toBeUndefined();
		expect(note('shooting', (d) => (d.augmentations = []))).toBeUndefined();
	});

	it('names an Edge that raises one past d12', () => {
		const raised = note('agility', (d) => {
			if (d.build.mode !== 'ledger') return;
			d.build.creation.attributes.agility = 12;
			d.build.advances.push({ edge: 'professional', choice: 'agility' });
		});
		expect(raised).toBe('d12+1 on the sheet, with Professional');
	});
});
