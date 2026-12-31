import { describe, expect, it } from 'vitest';
import { Item, LayerOp } from './schema.ts';
import { apocalypto2046v2 } from './rulesets.ts';

const crackShot = {
	id: 'crack-shot',
	name: 'Crack Shot',
	kind: 'edge',
	category: 'combat',
	source: { book: 'APOC', section: '5' },
	provenance: 'APOC, adapted',
	requirements: ['rank>=veteran', 'edge:marksman'],
	summary: 'Marksman grants the full Aim benefit instead.'
};

describe('rules-data schemas', () => {
	it('accepts a cited, paraphrased Edge and fills defaults', () => {
		const item = Item.parse(crackShot);
		expect(item.visibility).toBe('player');
		expect(item.access).toBe('open');
		expect(item.needsReview).toBe(false);
	});

	it('rejects ids that are not kebab-case', () => {
		expect(() => Item.parse({ ...crackShot, id: 'Crack Shot' })).toThrow();
	});

	it('rejects fields a kind does not have', () => {
		expect(() => Item.parse({ ...crackShot, strain: 2 })).toThrow();
	});

	it('rejects a summary longer than one line allows', () => {
		expect(() => Item.parse({ ...crackShot, summary: 'x'.repeat(241) })).toThrow();
	});

	it('checks a weapon specialization against the Shooting grid', () => {
		const m4 = {
			id: 'm4',
			name: 'M4 Carbine',
			kind: 'weapon',
			weaponType: 'ranged',
			damage: '2d8',
			source: { book: 'APOC', section: '8' },
			provenance: 'APOC',
			summary: 'Carbine.'
		};
		expect(Item.parse({ ...m4, spec: 'shooting/long-gun/self-loading' }).kind).toBe('weapon');
		expect(Item.parse({ ...m4, spec: 'shooting/aircraft' }).kind).toBe('weapon');
		expect(() => Item.parse({ ...m4, spec: 'shooting/long-gun/bolt' })).toThrow();
	});

	it('parses a ban operation', () => {
		expect(LayerOp.parse({ op: 'ban', id: 'soul-drain', reason: '§5' }).op).toBe('ban');
	});

	it('refuses a patch that changes id or kind', () => {
		expect(() =>
			LayerOp.parse({ op: 'patch', id: 'x', set: { kind: 'edge' }, reason: 'r' })
		).toThrow();
	});

	it('defines the v2.0 creation budget', () => {
		expect(apocalypto2046v2.settings.skillPoints).toBe(15);
		expect(apocalypto2046v2.settings.attributePoints).toBe(5);
	});
});
