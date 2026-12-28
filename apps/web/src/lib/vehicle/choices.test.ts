import type { CompiledRuleset } from '@sw-char/data';
import player from '@sw-char/data/compiled/apocalypto-2046-v2.player.json';
import { Rules, VehicleDoc, type VehicleInput } from '@sw-char/engine';
import { describe, expect, it } from 'vitest';
import { modChoices, weaponChoices } from './choices.ts';

const rules = new Rules(player as unknown as CompiledRuleset);
const doc = (over: Partial<VehicleInput>) =>
	VehicleDoc.parse({
		schema: 1,
		ruleset: rules.ruleset.id,
		name: 'Test',
		size: 7,
		locomotion: ['wheeled'],
		...over
	});
const mod = (id: string, over: Partial<VehicleInput> = {}) =>
	modChoices(doc(over), rules).find((c) => c.key === id)!;

describe('the lists of the vehicle editor', () => {
	it('gives each Mod its cost here, and what it gives back', () => {
		expect(mod('increased-speed').meta).toBe('4 slots');
		expect(mod('reduced-crew').meta).toBe('gives 4 back');
		// The second Armor of an advanced area is the one that costs.
		expect(mod('armor', { advanced: ['armor'] }).meta).toBe('0 slots');
		const one = { advanced: ['armor' as const], mods: [{ id: 'armor' }] };
		expect(mod('armor', one).meta).toBe('1 slot');
	});

	it('blocks what cannot be taken, and says why', () => {
		expect(mod('toughness', { mods: [{ id: 'toughness', count: 5 }] })).toMatchObject({
			status: 'blocked',
			reasons: ['Toughness may be taken 5 times at most.']
		});
		expect(mod('passenger-pod', { size: 8 }).status).toBe('blocked');
		expect(mod('four-wheel-drive', { locomotion: ['hover'] }).status).toBe('blocked');
		// Whichever of the two names the other.
		expect(mod('exposed-crew', { mods: [{ id: 'sealed' }] }).status).toBe('blocked');
		expect(mod('sealed', { mods: [{ id: 'exposed-crew' }] }).status).toBe('blocked');
	});

	it('leaves open what the rest of the design can still put right', () => {
		// It needs a Remote Control and nobody aboard, and there may be no slots left.
		expect(mod('drone').status).toBe('ok');
		expect(mod('armor', { size: 1, mods: [{ id: 'toughness', count: 3 }] }).status).toBe('ok');
		expect(mod('artificial-intelligence').status).toBe('gm');
	});

	it("offers the campaign's weapons and not those they replace", () => {
		const list = weaponChoices(doc({ size: 1 }), rules);
		const of = (id: string) => list.find((c) => c.key === id);
		expect(of('minigun')).toBeUndefined();
		expect(of('cp-minigun')).toMatchObject({ status: 'gm' });
		expect(of('mg-heavy')).toMatchObject({ status: 'ok' });
		expect(of('mg-heavy')?.meta).toMatch(/for Size \d+ or larger/);
	});
});
