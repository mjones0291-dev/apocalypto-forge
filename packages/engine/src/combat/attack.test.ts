import { describe, expect, it } from 'vitest';
import type { Arm } from './fighter.ts';
import type { RollInput } from './matter.ts';
import { FightError } from './table.ts';
import {
	butt,
	ceramic,
	extra,
	hatchet,
	helmet,
	joins,
	m4,
	pistol,
	Table,
	trait,
	vest
} from './test-table.ts';

const npc = { kind: 'npc' as const, bennies: 2 };

describe('the examples in Section 7', () => {
	it("Ada's Called Shot, and one injury at the place aimed for", () => {
		const t = new Table(
			joins('Ada'),
			joins('Sergeant', { toughness: 7, worn: [vest, helmet] }, npc)
		);
		// Shooting d8: an 8 and a 1 make 9, less 4 for the head. The Wild Die is a 2.
		t.roll(
			{
				type: 'attack',
				by: [t.id('Ada')],
				arm: m4.key,
				at: [{ id: t.id('Sergeant'), called: 'head' }]
			},
			8,
			1,
			2
		);
		expect(t.attack.shots[0]).toMatchObject({ total: 5, tn: 4, raises: 0, called: 'head' });
		t.roll({ type: 'damage', shots: [0] }, 6, 4);
		expect(t.attack.shots[0]!.damage).toMatchObject({ total: 14, armor: 2, toughness: 9 });
		t.roll({ type: 'take', shots: [0], typed: { part: 4 } });
		const s = t.state('Sergeant');
		expect(s).toMatchObject({ wounds: 1, shaken: true });
		expect(s.injuries.map((i) => i.name)).toEqual(['Head, Blinded: loses an eye (until healed)']);
	});

	it('a ceramic plate holds, then breaks, then is not there', () => {
		const t = new Table(joins('Ada', { worn: [ceramic] }), joins('Rifleman', {}, extra));
		const shoot = (...dice: number[]) =>
			t.roll(
				{ type: 'attack', by: [t.id('Rifleman')], arm: m4.key, at: [{ id: t.id('Ada') }] },
				...dice
			);
		shoot(5);
		t.roll({ type: 'damage', shots: [0] }, 7, 1);
		expect(t.attack.shots[0]!.damage).toMatchObject({ total: 8, toughness: 7 });
		t.roll({ type: 'take', shots: [0] }, 4);
		expect(t.state('Ada')).toMatchObject({ shaken: true, wounds: 0, plates: [] });
		expect(t.said).toContain('the plate holds (4)');

		t.change('Ada', { shaken: false });
		shoot(5);
		t.roll({ type: 'damage', shots: [0] }, 7, 4);
		t.roll({ type: 'take', shots: [0], typed: { injury: 2 } });
		expect(t.state('Ada')).toMatchObject({ wounds: 1, plates: [ceramic.key] });

		// From the front there is only the vest now, and AP 2 cancels it; the back plate is whole.
		shoot(5);
		t.roll({ type: 'damage', shots: [0] }, 3, 1);
		expect(t.attack.shots[0]!.damage).toMatchObject({ armor: 0, toughness: 5 });
		t.roll({ type: 'take', shots: [0] });
		shoot(5);
		t.roll({ type: 'damage', shots: [0], behind: true }, 3, 1);
		expect(t.attack.shots[0]!.damage).toMatchObject({ armor: 2, toughness: 7 });
	});

	it("Cody's Critical Failure: a jam cleared, and the rifle butt that holds", () => {
		const t = new Table(joins('Cody'), joins('Raider', {}, extra));
		const at = [{ id: t.id('Raider') }];
		t.roll({ type: 'attack', by: [t.id('Cody')], arm: m4.key, at }, 1, 1);
		expect(t.attack.mishaps).toEqual([t.id('Cody')]);
		t.roll({ type: 'mishap', by: t.id('Cody') }, 3, 4);
		expect(t.state('Cody').faults).toEqual({ 'M4|M4': 'jammed' });
		expect(() => t.roll({ type: 'attack', by: [t.id('Cody')], arm: m4.key, at })).toThrow(/jammed/);
		t.roll({ type: 'check', who: [t.id('Cody')], as: 'unjam', gear: 'M4|M4' }, 4, 2);
		t.roll({ type: 'accept' });
		expect(t.state('Cody')).toMatchObject({ faults: {}, wear: {} });

		t.roll({ type: 'attack', by: [t.id('Cody')], arm: butt.key, at }, 1, 1);
		t.roll({ type: 'mishap', by: t.id('Cody') }, 5, 3, 4, 3);
		expect(t.said).toContain('takes 7 against its Toughness of 10');
		expect(t.state('Cody')).toMatchObject({ faults: {}, wear: { M4: 3 } });
	});

	it('clearing a jam and failing critically makes it worse', () => {
		const t = new Table(joins('Cody'));
		t.change('Cody', { faults: { 'M4|M4': 'jammed' } });
		t.roll({ type: 'check', who: [t.id('Cody')], as: 'unjam', gear: 'M4|M4' }, 1, 1);
		t.roll({ type: 'accept' });
		expect(t.state('Cody')).toMatchObject({ faults: { 'M4|M4': 'stuck' }, wear: { M4: 3 } });
	});

	it('armor damage: a raise that Wounds, less Armor at Wear 8, and a Hasty Repair', () => {
		const t = new Table(joins('Ada', { worn: [vest] }), joins('Raider', {}, extra));
		t.change('Ada', { wear: { [vest.key]: 7 } });
		t.roll(
			{ type: 'attack', by: [t.id('Raider')], arm: hatchet.key, at: [{ id: t.id('Ada') }] },
			8,
			2
		);
		expect(t.attack.shots[0]).toMatchObject({ tn: 6, total: 10, raises: 1 });
		t.roll({ type: 'damage', shots: [0] }, 5, 4, 2);
		expect(t.attack.shots[0]!.damage).toMatchObject({ total: 11, toughness: 7 });
		t.roll({ type: 'take', shots: [0], typed: { injury: 2 } });
		expect(t.state('Ada')).toMatchObject({ wounds: 1, wear: { [vest.key]: 8 } });
		// At Wear 8 it gives 1 less, until the point gained in this fight is mended.
		const armor = () => {
			t.roll(
				{ type: 'attack', by: [t.id('Raider')], arm: hatchet.key, at: [{ id: t.id('Ada') }] },
				7
			);
			t.roll({ type: 'damage', shots: [0] }, 1, 1);
			const n = t.attack.shots[0]!.damage!.armor;
			t.roll({ type: 'take', shots: [0] });
			return n;
		};
		expect(armor()).toBe(1);
		t.roll(
			{
				type: 'check',
				who: [t.id('Ada')],
				as: 'patch',
				gear: vest.key,
				extra: [{ value: 5, reason: 'a friend' }]
			},
			3,
			4
		);
		t.roll({ type: 'accept' });
		expect(t.state('Ada').wear).toEqual({ [vest.key]: 7 });
		expect(armor()).toBe(2);
		expect(() =>
			t.roll({ type: 'check', who: [t.id('Ada')], as: 'patch', gear: vest.key })
		).toThrow(/nothing there/);
	});
});

describe('attack rolls', () => {
	it('range, cover, light and a Called Shot add up, and Aim takes 4 of it off (p. 98)', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, extra));
		const ask = (options: object) =>
			({
				type: 'attack',
				by: [t.id('Ada')],
				arm: m4.key,
				at: [{ id: t.id('Raider'), range: 'long', cover: -4, called: 'arm' }],
				options: { light: -2, ...options }
			}) satisfies RollInput;
		t.roll(ask({}), 7, 2);
		const total = () => t.attack.shots[0]!.total;
		expect(total()).toBe(7 - 4 - 4 - 2 - 2);
		t.roll({ type: 'close' });
		t.roll(ask({ aim: true }), 7, 2);
		expect(total()).toBe(7 - 12 + 4);
		t.roll({ type: 'close' });
		t.roll(ask({ aim: true, scope: true }), 7, 2);
		expect(total()).toBe(7 - 12 + 6);
	});

	it('spends the rounds its Rate of Fire takes, with Recoil (p. 93)', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, extra, { count: 2 }));
		const [a, b] = [t.id('Raider 1'), t.id('Raider 2')];
		t.roll(
			{
				type: 'attack',
				by: [t.id('Ada')],
				arm: m4.key,
				at: [
					{ id: a, dice: 2 },
					{ id: b, dice: 1 }
				],
				options: { rof: 3 }
			},
			7,
			2,
			3,
			6,
			1
		);
		// 7, 2 and 3 with −2; the Wild Die's 7 turns the first miss into a hit.
		expect(t.state('Ada').guns['M4|M4']?.loaded).toBe(20);
		expect(t.attack.shots.map((s) => s.to)).toEqual([a, a, b]);
		expect(t.attack.shots.filter((s) => s.raises >= 0)).toHaveLength(2);
	});

	it('fires a machine gun from the hip or from a mount (SWADE p. 75)', () => {
		const pk: Arm = {
			key: 'PK|',
			name: 'PK',
			skill: 'shooting',
			spec: 'shooting/support',
			die: { die: 8 },
			penalties: [{ value: -2, reason: 'Min Str' }],
			damage: '2d8+1',
			strength: false,
			ap: 3,
			rof: 3
		};
		const m2: Arm = { ...pk, key: 'M2HB|', name: 'M2HB', penalties: [], mountOnly: true };
		const t = new Table(joins('Ada', { arms: [pk, m2] }), joins('Raider', {}, extra));
		const total = (arm: Arm, options: object) => {
			const at = [{ id: t.id('Raider'), dice: 3 }];
			t.roll({ type: 'attack', by: [t.id('Ada')], arm: arm.key, at, options }, 7, 7, 7, 2);
			const n = t.attack.shots[0]!.total;
			t.roll({ type: 'close' });
			return n;
		};
		// In the hands: Min Str and Recoil, and Snapfire only for who has moved.
		expect(total(pk, { rof: 3 })).toBe(7 - 2 - 2);
		expect(total(pk, { rof: 3, moved: true })).toBe(7 - 2 - 2 - 2);
		expect(total(pk, { rof: 3, running: true })).toBe(7 - 2 - 2 - 2 - 2);
		// On a mount, none of them; and one gun is never fired any other way.
		expect(total(pk, { rof: 3, bipod: true })).toBe(7);
		expect(total(pk, { rof: 3, bipod: true, moved: true })).toBe(7);
		expect(total(m2, { rof: 3 })).toBe(7);
	});

	it('will not fire more than is loaded, or faster than it can', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, extra));
		const at = [{ id: t.id('Raider') }];
		const by = [t.id('Ada')];
		expect(() => t.roll({ type: 'attack', by, arm: m4.key, at, options: { rof: 4 } })).toThrow(
			/Rate of Fire/
		);
		t.change('Ada', { guns: { 'M4|M4': { loaded: 4 } } });
		expect(() => t.roll({ type: 'attack', by, arm: m4.key, at, options: { rof: 2 } })).toThrow(
			/4 loaded, and this takes 5/
		);
	});

	it('Wounds, Fatigue, Wear and Distracted count, once each', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, extra));
		t.change('Ada', { wounds: 2, fatigue: 1, distracted: true, wear: { M4: 6 } });
		t.roll({ type: 'attack', by: [t.id('Ada')], arm: m4.key, at: [{ id: t.id('Raider') }] }, 7, 2);
		expect(t.attack.shots[0]!.mods.map((m) => m.value)).toEqual([-2, -1, -2, -1]);
	});

	it('a modifier may be switched off, or one added', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, extra));
		t.change('Ada', { wounds: 2 });
		t.roll(
			{
				type: 'attack',
				by: [t.id('Ada')],
				arm: m4.key,
				at: [{ id: t.id('Raider') }],
				flip: ['wounds'],
				extra: [{ value: -1, reason: 'smoke' }]
			},
			7,
			2
		);
		expect(t.attack.shots[0]!.mods).toEqual([{ value: -1, reason: 'smoke' }]);
	});

	it('Parry is the target number hand to hand, with a shield, Prone and Defending', () => {
		const shield = { key: 'worn:Medium shield', name: 'Medium shield', parry: 2, cover: -2 };
		const t = new Table(joins('Ada', { shield }), joins('Raider', {}, extra));
		const hit = () => {
			t.roll(
				{ type: 'attack', by: [t.id('Raider')], arm: hatchet.key, at: [{ id: t.id('Ada') }] },
				3
			);
			const { tn } = t.attack.shots[0]!;
			t.roll({ type: 'close' });
			return tn;
		};
		expect(hit()).toBe(8);
		t.roll({ type: 'posture', id: t.id('Ada'), posture: 'defend' });
		expect(hit()).toBe(12);
		t.change('Ada', { prone: true });
		expect(hit()).toBe(10);
	});

	it('Gang Up stops at 4, and Block takes 1 off (p. 101)', () => {
		const t = new Table(joins('Ada', { traits: [trait('block')] }), joins('Raider', {}, extra));
		const gang = (n: number) => {
			t.roll(
				{
					type: 'attack',
					by: [t.id('Raider')],
					arm: hatchet.key,
					at: [{ id: t.id('Ada') }],
					options: { gang: n }
				},
				3
			);
			const mods = t.attack.shots[0]!.mods;
			t.roll({ type: 'close' });
			return mods.find((m) => m.reason === 'Gang Up')?.value;
		};
		expect(gang(6)).toBe(3);
		expect(gang(2)).toBe(1);
		expect(gang(1)).toBeUndefined();
	});

	it('Dodge does not add to cover (p. 42), nor does being Prone (p. 105)', () => {
		const t = new Table(joins('Ada', { traits: [trait('dodge')] }), joins('Raider', {}, extra));
		const total = (cover: number) => {
			t.roll(
				{
					type: 'attack',
					by: [t.id('Raider')],
					arm: m4.key,
					at: [{ id: t.id('Ada'), cover }]
				},
				7
			);
			const n = t.attack.shots[0]!.total;
			t.roll({ type: 'close' });
			return n;
		};
		expect([total(0), total(-2), total(-4)]).toEqual([5, 5, 3]);
		t.change('Ada', { prone: true });
		expect([total(0), total(-6)]).toEqual([3, 1]);
	});

	it('a Wild Attack leaves it Vulnerable, and a Joker is +2 to both rolls', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, extra));
		t.deal('RJ', '2C');
		t.roll(
			{
				type: 'attack',
				by: [t.id('Ada')],
				arm: hatchet.key,
				at: [{ id: t.id('Raider') }],
				options: { wild: true }
			},
			5,
			2
		);
		expect(t.attack.shots[0]!.total).toBe(9);
		expect(t.state('Ada').vulnerable).toBe(true);
		t.roll({ type: 'damage', shots: [0] }, 2, 3);
		expect(t.attack.shots[0]!.damage!.total).toBe(9);
		// It lasts through its next turn.
		t.roll({ type: 'waive', shots: [0] });
		t.do({ type: 'next' });
		expect(t.state('Ada').vulnerable).toBe(true);
	});

	it('several attack together, each with a die of its own', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, extra, { count: 3 }));
		const by = [1, 2, 3].map((n) => t.id(`Raider ${n}`));
		t.roll({ type: 'attack', by, arm: m4.key, at: [{ id: t.id('Ada') }] }, 7, 3, 1, 1);
		expect(t.attack.shots.map((s) => s.raises)).toEqual([0, -1, -1]);
		expect(t.attack.mishaps).toEqual([by[2]]);
		expect(
			by.map((id) => t.fight.combatants.find((c) => c.id === id)!.state.guns['M4|M4'])
		).toEqual([29, 29, 29].map((loaded) => ({ loaded })));
	});

	it('Frenzy rolls two dice with one Wild Die, and only with the Edge', () => {
		const ask = (t: Table) =>
			({
				type: 'attack',
				by: [t.id('Ada')],
				arm: hatchet.key,
				at: [{ id: t.id('Raider'), dice: 2 }],
				options: { frenzy: true }
			}) satisfies RollInput;
		const plain = new Table(joins('Ada'), joins('Raider', {}, extra));
		expect(() => plain.roll(ask(plain))).toThrow(/Frenzy/);
		const t = new Table(joins('Ada', { traits: [trait('frenzy')] }), joins('Raider', {}, extra));
		t.roll(ask(t), 7, 3, 5);
		expect(t.attack.shots.map((s) => s.total)).toEqual([7, 5]);
		expect(t.who('Ada').used).toEqual({ frenzy: 1 });
	});

	it('keeps the better of a reroll, and a Critical Failure ends them (p. 89)', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, extra));
		const ada = t.id('Ada');
		t.roll({ type: 'attack', by: [ada], arm: m4.key, at: [{ id: t.id('Raider') }] }, 3, 2);
		t.roll({ type: 'reroll', roll: 0, paidBy: ada }, 7, 2);
		expect(t.attack.shots[0]).toMatchObject({ total: 7, raises: 0 });
		t.roll({ type: 'reroll', roll: 0, paidBy: ada }, 2, 5);
		expect(t.attack.shots[0]!.total).toBe(7);
		t.roll({ type: 'reroll', roll: 0, paidBy: ada }, 1, 1);
		expect(t.attack.mishaps).toEqual([ada]);
		expect(t.state('Ada').bennies).toBe(0);
		expect(() => t.roll({ type: 'reroll', roll: 0, paidBy: 'free' })).toThrow(/Critical/);
	});

	it('takes a roll typed in, and refuses one that Aced and stopped', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, extra));
		const ask = (dice: number[], wild: number) =>
			({
				type: 'attack',
				by: [t.id('Ada')],
				arm: m4.key,
				at: [{ id: t.id('Raider') }],
				typed: [{ dice, wild }]
			}) satisfies RollInput;
		expect(() => t.roll(ask([8], 2))).toThrow(FightError);
		t.roll(ask([11], 2));
		expect(t.attack.shots[0]).toMatchObject({ total: 11, raises: 1 });
		t.roll({ type: 'damage', shots: [0], typed: [15] });
		expect(t.attack.shots[0]!.damage).toMatchObject({ total: 15, toughness: 5 });
	});
});

describe('damage', () => {
	const hit = (t: Table, by: string, to: string, arm: string, more: object = {}) =>
		t.roll({ type: 'attack', by: [t.id(by)], arm, at: [{ id: t.id(to), ...more }] }, 7, 2);

	it('ballistic armor slows a low-velocity round, and not a rifle’s (Section 7)', () => {
		const t = new Table(joins('Ada'), joins('Raider', { worn: [vest] }, npc));
		hit(t, 'Ada', 'Raider', pistol.key);
		t.roll({ type: 'damage', shots: [0] }, 5, 5);
		expect(t.attack.shots[0]!.damage).toMatchObject({ total: 6, armor: 1 });
		t.roll({ type: 'waive', shots: [0] });
		hit(t, 'Ada', 'Raider', m4.key);
		t.roll({ type: 'damage', shots: [0] }, 5, 5);
		expect(t.attack.shots[0]!.damage).toMatchObject({ total: 10, armor: 0 });
	});

	it('Shaken twice is a Wound, but not for the Hardy (p. 94)', () => {
		for (const [traits, wounds] of [
			[[], 1],
			[[trait('hardy')], 0]
		] as const) {
			const t = new Table(joins('Ada'), joins('Raider', { traits: [...traits] }, npc));
			t.change('Raider', { shaken: true });
			hit(t, 'Ada', 'Raider', m4.key);
			t.roll({ type: 'damage', shots: [0] }, 4, 3);
			t.roll({ type: 'take', shots: [0], typed: { injury: 2 } });
			expect(t.state('Raider')).toMatchObject({ shaken: true, wounds });
		}
	});

	it('one hit does 4 Wounds at most, and an Extra goes down at one', () => {
		const t = new Table(joins('Ada'), joins('Boss', {}, { ...npc, maxWounds: 5 }));
		hit(t, 'Ada', 'Boss', m4.key);
		t.roll({ type: 'damage', shots: [0], typed: [60] });
		t.roll({ type: 'take', shots: [0], typed: { injury: 3 } });
		expect(t.state('Boss').wounds).toBe(4);
		const u = new Table(joins('Ada'), joins('Raider', {}, extra));
		hit(u, 'Ada', 'Raider', m4.key);
		u.roll({ type: 'damage', shots: [0], typed: [9] });
		u.roll({ type: 'take', shots: [0] });
		expect(u.state('Raider')).toMatchObject({ incapacitated: true, injuries: [] });
	});

	it('Soaking every Wound takes Shaken away as well (p. 96)', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, npc));
		hit(t, 'Raider', 'Ada', m4.key);
		t.roll({ type: 'damage', shots: [0], typed: [13] });
		t.roll({ type: 'soak', shot: 0, paidBy: t.id('Ada') }, 4, 3);
		expect(t.attack.shots[0]!.soak).toMatchObject({ removed: 1 });
		t.roll({ type: 'soak', shot: 0, paidBy: t.id('Ada') }, 6, 2, 3);
		expect(t.attack.shots[0]!.soak).toMatchObject({ removed: 2 });
		t.roll({ type: 'take', shots: [0] });
		expect(t.state('Ada')).toMatchObject({ wounds: 0, shaken: false, bennies: 1, injuries: [] });
	});

	it('a Soak stands when the damage goes up after it (p. 96)', () => {
		for (const by of ['redamage', 'conviction'] as const) {
			const t = new Table(joins('Ada'), joins('Raider', {}, npc));
			t.change('Raider', { conviction: 1 });
			hit(t, 'Raider', 'Ada', m4.key);
			t.roll({ type: 'damage', shots: [0], typed: [9] });
			t.roll({ type: 'soak', shot: 0, paidBy: t.id('Ada') }, 4, 3);
			const [soak, before] = [t.attack.shots[0]!.soak, t.attack.shots[0]!.damage!.total];
			expect(soak).toMatchObject({ removed: 1 });
			if (by === 'redamage') t.roll({ type: by, shot: 0, paidBy: 'free', typed: 13 });
			else t.roll({ type: by, shot: 0 }, 4);
			expect(t.attack.shots[0]!.damage!.total).toBe(before + 4);
			expect(t.attack.shots[0]!.soak).toEqual(soak);
			expect(t.state('Ada').bennies).toBe(2);
			t.roll({ type: 'take', shots: [0], typed: { injury: 3 } });
			expect(t.state('Ada')).toMatchObject({ wounds: 1, shaken: true });
		}
	});

	it('the GM’s Bennies are not for the players', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, npc));
		t.do({ type: 'pool', n: 2 });
		hit(t, 'Raider', 'Ada', m4.key);
		t.roll({ type: 'damage', shots: [0], typed: [13] });
		expect(() => t.roll({ type: 'soak', shot: 0, paidBy: 'pool' })).toThrow(/GM/);
	});

	it('brought down: the injury is the hit’s, and the Vigor roll says how long (Section 7)', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, npc));
		t.change('Ada', { wounds: 3 });
		hit(t, 'Raider', 'Ada', m4.key);
		t.roll({ type: 'damage', shots: [0], typed: [9] });
		t.roll({ type: 'take', shots: [0], typed: { injury: 5, part: 3 } });
		const guts = 'Guts, Battered: Vigor down a die';
		expect(t.state('Ada')).toMatchObject({ incapacitated: true, injuries: [{ name: guts }] });
		expect(t.who('Ada').owes).toEqual([{ roll: 'incapacitated', injury: guts }]);
		// Vigor is a d4 now, and three Wounds are −3.
		t.roll({ type: 'check', who: [t.id('Ada')], as: 'incapacitated' }, 3, 4);
		t.roll({ type: 'accept' });
		expect(t.state('Ada')).toMatchObject({
			bleedingOut: true,
			injuries: [{ name: `${guts} (permanent)` }]
		});
		expect(t.who('Ada').owes).toEqual([]);
	});

	it('only silver Wounds a werewolf, and it does 4 more', () => {
		const wolf = {
			traits: [
				trait('invulnerability', { text: 'only silver Wounds it' }),
				trait('weakness', { text: 'Silver: +4 damage, −4 to resist' })
			]
		};
		const blade = { ...hatchet, key: 'Silver|', silver: true };
		const t = new Table(joins('Ada', { arms: [hatchet, blade] }), joins('Wolf', wolf, npc));
		hit(t, 'Ada', 'Wolf', hatchet.key);
		t.roll({ type: 'damage', shots: [0] }, 5, 5);
		t.roll({ type: 'take', shots: [0] });
		expect(t.state('Wolf')).toMatchObject({ shaken: true, wounds: 0 });
		hit(t, 'Ada', 'Wolf', blade.key);
		t.roll({ type: 'damage', shots: [0] }, 5, 5);
		expect(t.attack.shots[0]!.damage!.total).toBe(14);
		t.roll({ type: 'take', shots: [0], typed: { injury: 2 } });
		expect(t.state('Wolf').wounds).toBe(2);
	});

	it('the undead take no more from a shot to the head, unless the head is their weakness', () => {
		for (const [more, total] of [
			[[], 6],
			[[trait('weakness', { text: 'Head' })], 10]
		] as const) {
			const t = new Table(
				joins('Ada'),
				joins('Zombie', { traits: [trait('undead'), ...more] }, extra)
			);
			t.roll(
				{
					type: 'attack',
					by: [t.id('Ada')],
					arm: m4.key,
					at: [{ id: t.id('Zombie'), called: 'head' }]
				},
				8,
				1,
				2
			);
			t.roll({ type: 'damage', shots: [0] }, 3, 3);
			expect(t.attack.shots[0]!.damage!.total).toBe(total);
		}
	});

	it('Dead Shot: with a Joker, the first hit of the round does double damage', () => {
		const t = new Table(
			joins('Ada', { traits: [trait('dead-shot')] }),
			joins('Boss', { toughness: 30 }, npc)
		);
		t.deal('RJ', '2C');
		const damage = () => {
			hit(t, 'Ada', 'Boss', m4.key);
			t.roll({ type: 'damage', shots: [0] }, 5, 3, 1);
			const n = t.attack.shots[0]!.damage!.total;
			t.roll({ type: 'take', shots: [0] });
			return n;
		};
		expect([damage(), damage()]).toEqual([22, 11]);
	});

	it('an ally may take the blow (Fanatics, p. 138)', () => {
		const t = new Table(joins('Ada'), joins('Boss', {}, npc), joins('Raider', {}, extra));
		hit(t, 'Ada', 'Boss', m4.key);
		expect(() => t.roll({ type: 'swap', shot: 0, to: t.id('Ada') })).toThrow(/ally/);
		t.roll({ type: 'swap', shot: 0, to: t.id('Raider') });
		expect(t.attack.shots[0]!.to).toBe(t.id('Raider'));
	});

	it('Conviction adds a d6 that Aces (p. 136)', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, npc));
		t.change('Ada', { conviction: 2 });
		t.roll({ type: 'attack', by: [t.id('Ada')], arm: m4.key, at: [{ id: t.id('Raider') }] }, 3, 2);
		t.roll({ type: 'conviction', roll: 0 }, 6, 2);
		expect(t.attack.shots[0]).toMatchObject({ total: 11, raises: 1 });
		t.roll({ type: 'damage', shots: [0] }, 1, 1, 1);
		t.roll({ type: 'conviction', shot: 0 }, 4);
		expect(t.attack.shots[0]!.damage!.total).toBe(7);
		expect(t.state('Ada').conviction).toBe(0);
	});
});

describe('templates', () => {
	const grenade = {
		...hatchet,
		key: 'Grenade|',
		name: 'Grenade',
		skill: 'athletics' as const,
		damage: '3d6 MBT',
		strength: false,
		range: '5/10/20'
	};

	it('whoever is under a blast is hit, unless it dives clear (p. 97)', () => {
		const t = new Table(
			joins('Ada', { arms: [grenade] }),
			joins('Raider', {}, extra, { count: 2 })
		);
		const [a, b] = [t.id('Raider 1'), t.id('Raider 2')];
		t.roll({ type: 'attack', by: [t.id('Ada')], arm: grenade.key, at: [{ id: a }] }, 5, 2);
		expect(t.attack.area).toMatchObject({ template: 'MBT', caught: false });
		// Agility d8 at −2: 7 is clear, 3 is not.
		t.roll({ type: 'catch', who: [a, b], evade: true }, 7, 3);
		expect(t.attack.shots.map((s) => s.raises)).toEqual([-1, 0]);
		expect(() => t.roll({ type: 'damage', shots: [0] })).toThrow(/clear/);
		t.roll({ type: 'damage', shots: [1] }, 4, 4, 3);
		t.roll({ type: 'take', shots: [1] });
		expect(t.state('Raider 2').incapacitated).toBe(true);
	});

	it('one that misses drifts, and still goes off', () => {
		const t = new Table(joins('Ada', { arms: [grenade] }), joins('Raider', {}, extra));
		const at = [{ id: t.id('Raider'), range: 'medium' as const }];
		t.roll({ type: 'attack', by: [t.id('Ada')], arm: grenade.key, at }, 3, 2, 4, 9);
		expect(t.attack.notes[0]).toContain('drifts 8″ toward 9');
		t.roll({ type: 'catch', who: [t.id('Raider')] });
		t.roll({ type: 'damage', shots: [0] }, 1, 1, 1);
	});

	it('suppressive fire Distracts on a success and hits on a raise, no more than its RoF', () => {
		const saw = { ...m4, rof: 2 };
		const t = new Table(joins('Ada', { arms: [saw] }), joins('Raider', {}, extra, { count: 4 }));
		const who = [1, 2, 3, 4].map((n) => t.id(`Raider ${n}`));
		t.roll(
			{
				type: 'attack',
				by: [t.id('Ada')],
				arm: saw.key,
				at: [{ id: who[0]! }],
				options: { rof: 2, suppress: true }
			},
			8,
			3,
			2
		);
		expect(t.state('Ada').guns['M4|M4']?.loaded).toBe(15);
		t.roll({ type: 'catch', who });
		expect(who.every((id) => t.fight.combatants.find((c) => c.id === id)!.state.distracted)).toBe(
			true
		);
		expect(t.attack.shots.filter((s) => !s.done)).toHaveLength(2);
		// No bonus damage for the raise.
		t.roll({ type: 'damage', shots: [0] }, 2, 2);
	});
});
