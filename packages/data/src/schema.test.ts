import { describe, expect, it } from 'vitest';
import { BaseItem, LayerOp } from './schema.ts';
import { apocalypto2046v2 } from './rulesets.ts';

describe('rules-data schemas', () => {
	it('accepts a cited, paraphrased Edge', () => {
		const item = BaseItem.parse({
			id: 'crack-shot',
			name: 'Crack Shot',
			kind: 'edge',
			source: { book: 'APOC', section: '5' },
			provenance: 'APOC, adapted',
			requirements: ['rank>=Veteran', 'edge:marksman'],
			summary: 'Marksman grants the full Aim benefit instead.'
		});
		expect(item.visibility).toBe('player');
	});

	it('rejects ids that are not kebab-case', () => {
		expect(() =>
			BaseItem.parse({
				id: 'Crack Shot',
				name: 'Crack Shot',
				kind: 'edge',
				source: { book: 'APOC' },
				provenance: 'APOC',
				summary: 'x'
			})
		).toThrow();
	});

	it('parses a ban operation', () => {
		expect(LayerOp.parse({ op: 'ban', id: 'soul-drain', reason: '§5' }).op).toBe('ban');
	});

	it('defines the v2.0 creation budget', () => {
		expect(apocalypto2046v2.settings.skillPoints).toBe(15);
		expect(apocalypto2046v2.settings.attributePoints).toBe(5);
	});
});
