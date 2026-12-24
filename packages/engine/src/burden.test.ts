import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CompiledRuleset } from '@sw-char/data';
import { describe, expect, it } from 'vitest';
import {
	blankSheet,
	CharacterDoc,
	characterSheet,
	evaluate,
	fighter,
	Rules,
	statBlock,
	usualTop
} from './index.ts';
import { protection } from './combat/damage.ts';
import { selfMods } from './combat/mods.ts';
import type { Combatant } from './combat/table.ts';
import { gearName, wornName } from './combat/state.ts';
import { joins, Table } from './combat/test-table.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const rules = new Rules(
	JSON.parse(
		readFileSync(
			path.join(here, '..', '..', 'data', 'compiled', 'apocalypto-2046-v2.gm.json'),
			'utf8'
		)
	) as CompiledRuleset
);

type Die = 4 | 6 | 8 | 10 | 12;
function person(
	strength: Die,
	change: Partial<CharacterDoc> = {},
	traits: { edges?: string[]; hindrances?: string[]; bonus?: number } = {}
): CharacterDoc {
	const doc = blankSheet('Test', rules.ruleset.id, 'npc');
	if (doc.build.mode !== 'sheet') throw new Error('unreachable');
	doc.build.attributes = { agility: 8, smarts: 6, spirit: 6, strength, vigor: 6 };
	if (traits.bonus) doc.build.attributeBonus = { strength: traits.bonus };
	doc.build.skills = [{ id: 'shooting', die: 8, specializations: [] }];
	doc.build.edges = (traits.edges ?? []).map((id) => ({ id }));
	doc.build.hindrances = (traits.hindrances ?? []).map((id) => ({ id, major: false }));
	return CharacterDoc.parse({ ...doc, ...change });
}
const burden = (d: CharacterDoc) => evaluate(d, rules).burden;
const weight = (entry: string) => burden(person(6, { gear: [entry] })).gear[0]!;
const crate = (weight: number) => ({
	gear: ['a crate'],
	carry: [{ item: 'a crate', weight }]
});

describe('the load (SWADE p. 67)', () => {
	it('has its limit from Strength, and what counts it higher', () => {
		expect(([4, 6, 8, 10, 12] as const).map((d) => burden(person(d)).limit)).toEqual([
			20, 40, 60, 80, 100
		]);
		expect(burden(person(12, {}, { bonus: 2 })).limit).toBe(140);
		expect(burden(person(8, {}, { edges: ['soldier'] })).limit).toBe(80);
		expect(burden(person(8, {}, { edges: ['soldier', 'brawny'] })).limit).toBe(100);
		expect(burden(person(12, {}, { edges: ['soldier', 'brawny'] })).limit).toBe(140);
		// Obese is about what is worn, and not about what is carried.
		expect(burden(person(8, {}, { hindrances: ['obese'] })).limit).toBe(60);
	});

	it('encumbers past the limit, and worse at three and four times it', () => {
		const at = (w: number) => {
			const d = person(6, crate(w));
			return [burden(d).level, characterSheet(d, evaluate(d, rules), rules).pace.split(',')[0]];
		};
		expect(at(40)).toEqual(['light', '6']);
		expect(at(41)).toEqual(['encumbered', '4 (6 unburdened)']);
		expect(at(120)).toEqual(['heavy', '1 (6 unburdened)']);
		expect(at(161)).toEqual(['over', '1 (6 unburdened)']);
	});

	it('weighs what the gear list names, by its count', () => {
		for (const [entry, lb] of Object.entries({
			'M4 Carbine (40 rounds)': 7.8,
			"three days' rations": 9,
			'thirteen candles': 13,
			'3 × Blanket': 12,
			'pack, bedroll, mess kit and canteen': 10,
			'20 rounds of 9mm': 0.8,
			'10 shells of 12-gauge': 0.6,
			'20 rounds of 7.62×39mm': 0.4,
			'1 round of .50 BMG': 0.3,
			'bow and 40 arrows': 11,
			'powder and ball for 20 shots': 1,
			'two Glock 17s': 4,
			'Kevlar vest with steel plate': 30,
			'Kevlar vest with ceramic inserts': 17,
			'ceramic plates': 17,
			'M4 with M203': 10,
			'M2022 handgun with a red dot': 3
		}))
			expect(weight(entry).weight, entry).toBe(lb);
	});

	it('says what it cannot weigh', () => {
		const b = burden(person(6, { gear: ['a lucky coin', 'M4 with a thermal scope'] }));
		expect(b.gear[0]).toEqual({ name: 'a lucky coin' });
		expect(b.gear[1]).toMatchObject({ weight: 7, partly: true });
		expect(b.unknown).toBe(2);
	});

	it('leaves out what is not on the character', () => {
		const gear = ['a horse and tack', 'a share in a river boat', 'TALOS suit', 'Kevlar vest'];
		const worn = { armor: ['kevlar-vest'] };
		const b = burden(person(6, { gear, worn }));
		expect(b.gear.map((g) => g.free)).toEqual(['mount', 'mount', 'powered', 'worn']);
		expect(b.carried).toBe(5);
		expect(burden(person(6, { gear })).carried).toBe(5);
		const left = person(6, {
			gear: ['anvil'],
			carry: [{ item: 'anvil', weight: 200, left: true }]
		});
		expect(burden(left).carried).toBe(0);
		// A saddle with no horse under it.
		const saddle = { gear: ['Saddle'], carry: [{ item: 'Saddle', left: false }] };
		expect(burden(person(6, saddle)).carried).toBe(10);
	});
});

describe('layers of armor (SWADE p. 65)', () => {
	const vestAndCoat = ['kevlar-vest', 'leather-jacket', 'cloth-jacket'];
	const torso = (d: CharacterDoc) => evaluate(d, rules).derived.armor;

	it('adds half the lesser layer, whichever is on top', () => {
		const two = ['thick-leather-jacket', 'plated-breastplate'];
		for (const top of [['plated-breastplate'], ['thick-leather-jacket']])
			expect(torso(person(12, { worn: { armor: two, top } }))).toBe(5);
	});

	it('counts one base layer and one top layer', () => {
		const both = person(12, {
			worn: { armor: ['plated-breastplate', 'thick-leather-jacket'], top: [] }
		});
		expect(torso(both)).toBe(4);
		expect(evaluate(both, rules).issues.map((i) => i.message)).toContain(
			'Thick leather jacket adds nothing on the torso: only one base layer and one top layer count.'
		);
	});

	it('reads a character saved before layers as it did', () => {
		const d = person(12, { worn: { armor: vestAndCoat } });
		expect(torso(d)).toBe(2);
		expect(torso(person(12, { worn: { armor: ['kevlar-vest', 'plated-breastplate'] } }))).toBe(5);
		expect(usualTop({ armor: ['plated-breastplate', 'kevlar-vest'] }, rules)).toEqual([
			'plated-breastplate'
		]);
	});

	it('takes a vest with inserts for one piece (Section 7)', () => {
		const d = person(12, { worn: { armor: ['kevlar-vest', 'ceramic-inserts'] } });
		expect(torso(d)).toBe(4);
		expect(burden(d).carried).toBe(17);
	});
});

describe('Minimum Strength of armor (SWADE p. 66)', () => {
	const weak = (d: CharacterDoc) => burden(d).weak.map((w) => [w.name, w.minStr, w.short]);

	it('counts each die type short, on every piece', () => {
		const worn = { armor: ['plated-breastplate', 'plated-greaves'], shield: 'large-shield' };
		const d = person(6, { worn });
		expect(weak(d)).toEqual([
			['Plated breastplate', 'd10', 2],
			['Plated greaves', 'd10', 2],
			['Large or riot shield', 'd8', 1]
		]);
		expect(burden(d).short).toBe(5);
		expect(weak(person(10, { worn }))).toEqual([]);
		expect(weak(person(6, { worn }, { edges: ['soldier', 'brawny'] }))).toEqual([]);
	});

	it('is a die type higher for the heavier of two layers, and d12+1 past d12', () => {
		const worn = { armor: ['kevlar-vest', 'leather-jacket'], top: ['leather-jacket'] };
		expect(weak(person(6, { worn }))).toEqual([['Kevlar vest', 'd8', 1]]);
		// It is the heavier piece's, though the other protects better.
		const plate = {
			armor: ['republic-concealable-armor', 'plated-breastplate'],
			top: ['plated-breastplate']
		};
		expect(weak(person(10, { worn: plate }))).toEqual([['Plated breastplate', 'd12', 1]]);
		const lead = { name: 'Lead coat', armor: 9, covers: ['torso' as const], minStr: 'd12' };
		const heavy = { worn: { armor: [lead, 'kevlar-vest'], top: ['Lead coat'] } };
		expect(weak(person(12, heavy))).toEqual([['Lead coat', 'd12+1', 1]]);
		expect(weak(person(12, heavy, { bonus: 1 }))).toEqual([]);
	});

	it('says what each piece asks for as worn, though the wearer is strong enough', () => {
		// Don Wulf's case: Strength d10, Brawny and Soldier, steel inserts over concealable armor.
		const armor = ['republic-concealable-armor', 'steel-inserts'];
		const d = person(
			10,
			{ worn: { armor, top: ['steel-inserts'] } },
			{ edges: ['soldier', 'brawny'] }
		);
		expect(burden(d)).toMatchObject({
			bears: 'd12+1',
			needs: [
				{ name: 'Republic concealable armor', minStr: 'd4' },
				{ name: 'Kevlar vest with steel plate', minStr: 'd12', layered: true }
			],
			short: 0
		});
		const printed = characterSheet(d, evaluate(d, rules), rules).armor;
		expect(printed.map((a) => a.minStr)).toEqual(['d4', 'd12']);
		// The vest the plates go in is part of them, and no second layer (Section 7).
		const vest = person(10, { worn: { armor: ['kevlar-vest', 'steel-inserts'] } });
		expect(burden(vest).needs).toEqual([{ name: 'Kevlar vest with steel plate', minStr: 'd10' }]);
	});

	it('is harder for the Obese', () => {
		const worn = { armor: ['kevlar-vest'] };
		expect(weak(person(6, { worn }, { hindrances: ['obese'] }))).toHaveLength(1);
	});

	it('asks nothing of the wearer of powered armor', () => {
		expect(weak(person(4, { worn: { armor: ['talos'] } }))).toEqual([]);
		expect(burden(person(4, { worn: { armor: ['talos'] } }))).toMatchObject({
			carried: 0,
			limit: 100
		});
	});
});

describe('in print and in a fight', () => {
	it('gives the Burden line only to one who has a burden', () => {
		const line = (d: CharacterDoc) =>
			statBlock(d, evaluate(d, rules), rules).lines.find((l) => l.key === 'burden')?.text;
		expect(line(person(6))).toBeUndefined();
		expect(line(person(6, crate(50)))).toContain('Encumbered: 50 lb of 40');
	});

	const made = (d: CharacterDoc) => fighter(d, evaluate(d, rules), rules);
	it('goes into the fight only where there is one', () => {
		expect(made(person(10)).burden).toBeUndefined();
		const d = person(6, { worn: { armor: ['plated-breastplate'] }, ...crate(30) });
		expect(made(d).burden).toEqual({ armor: -2, load: -2 });
	});

	it('takes both from Agility and what is linked to it, and nothing else', () => {
		const t = new Table(joins('Ada', { burden: { armor: -1, load: -2 } }));
		const on = (trait: string) =>
			selfMods(t.fight, t.who('Ada'), trait)
				.filter((m) => m.key.startsWith('burden:'))
				.map((m) => m.value);
		for (const trait of ['agility', 'shooting', 'athletics', 'stealth'])
			expect(on(trait), trait).toEqual([-1, -2]);
		for (const trait of ['strength', 'vigor', 'notice']) expect(on(trait), trait).toEqual([]);
	});

	it('keeps the Wear and the ruined plates saved under the old names', () => {
		const x = made(person(12, { worn: { armor: ['ceramic-inserts'] } }));
		expect(x.worn[0]).toMatchObject({
			key: 'worn:Ceramic inserts',
			name: 'Kevlar vest with ceramic plate'
		});
		expect(gearName('worn:Ceramic inserts')).toBe('Kevlar vest with ceramic plate');
		expect(wornName('worn:Kevlar helmet')).toBe('Kevlar helmet');
		const ruined = {
			state: { wear: {}, plates: ['worn:Ceramic inserts'] },
			profile: { gear: { wear: [] } }
		} as unknown as Combatant;
		expect(protection(ruined, x, { called: undefined } as never).armor).toBe(2);
	});

	it('reads a fighter from before layers as it did', () => {
		const x = made(person(12, { worn: { armor: ['kevlar-vest', 'plated-breastplate'] } }));
		for (const w of x.worn) delete w.layer;
		delete x.burden;
		const c = {
			state: { wear: {}, plates: [] },
			profile: { gear: { wear: [] } }
		} as unknown as Combatant;
		// The better in full and half the next, as before.
		expect(protection(c, x, { called: undefined } as never).armor).toBe(5);
	});

	it('meets a hit with the layers as chosen', () => {
		const armor = ['kevlar-vest', 'plated-breastplate', 'thick-leather-jacket'];
		const x = made(person(12, { worn: { armor, top: ['plated-breastplate'] } }));
		const c = {
			state: { wear: {}, plates: [] },
			profile: { gear: { wear: [] } }
		} as unknown as Combatant;
		expect(protection(c, x, { called: undefined } as never).armor).toBe(5);
		expect(protection(c, x, { called: 'arm' } as never).armor).toBe(2);
	});
});
