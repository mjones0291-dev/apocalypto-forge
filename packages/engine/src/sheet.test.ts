import { describe, expect, it } from 'vitest';
import { evaluate } from './evaluate.ts';
import { characterSheet } from './sheet.ts';
import { statBlock } from './statblock.ts';
import { testData, testVeterans } from './test-data.ts';

const { rules, profiles } = testData();
const veterans = testVeterans();
const sheetOf = (doc: (typeof veterans)[number]) =>
	characterSheet(doc, evaluate(doc, rules), rules);
const veteran = (name: string) => sheetOf(veterans.find((v) => v.name.includes(name))!);
const profile = (id: string) => sheetOf(profiles.find((p) => p.id === id)!.doc);

describe('the character sheet', () => {
	it("agrees with every stat block's Toughness and Parry", () => {
		for (const doc of [...veterans, ...profiles.map((p) => p.doc)]) {
			const combat = statBlock(doc, evaluate(doc, rules), rules).lines.find(
				(l) => l.key === 'combat'
			)!.text;
			const s = sheetOf(doc);
			expect(combat).toContain(`**Parry** ${s.parry.split(' ')[0]}`);
			expect(combat).toContain(`**Toughness** ${s.toughness.split(' (')[0]}`);
		}
	});

	it('lays out the Shooting grid', () => {
		expect(veteran('Don Wulf').shooting).toEqual({
			columns: ['Muzzle-loading', 'Manual', 'Self-loading'],
			rows: [
				{ name: 'Pistol', cells: [-2, -2, 0] },
				{ name: 'Long Gun', cells: [-2, -2, 0] }
			],
			off: [
				{ name: 'Support Weapons', value: -2 },
				{ name: 'Aircraft Weapons', value: -2 },
				{ name: 'Bow', value: -2 }
			]
		});
		// Section 24 writes most profiles without specializations; there is no grid to give.
		expect(profile('raider').shooting).toBeUndefined();
	});

	it('casts under iron and electron, implants included (Section 6)', () => {
		expect(veteran('Anathema').arcane!.places.map((p) => p.dice)).toEqual([
			'd12',
			'd12−2',
			'd12−4'
		]);
		const sven = veteran('Sven').arcane!;
		expect(sven.implants).toBe(-1);
		expect(sven.places.map((p) => p.modifier)).toEqual([-1, -3, -5]);
	});

	it('counts the Wounds a character can take, and its Bennies', () => {
		expect(veteran('Don Wulf')).toMatchObject({ wounds: 3, bennies: 3 });
		expect(profile('raider')).toMatchObject({ wounds: 0, bennies: 0 });
		expect(profile('raider-boss')).toMatchObject({ wounds: 3, bennies: 2 });
	});

	it('leaves nothing on the gear list out', () => {
		for (const doc of veterans) expect(sheetOf(doc).gear.map((g) => g.text)).toEqual(doc.gear);
	});
});
