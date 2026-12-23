import { describe, expect, it } from 'vitest';
import type { RollInput } from './matter.ts';
import { extra, hatchet, joins, sheet, Table, trait } from './test-table.ts';

const npc = { kind: 'npc' as const, bennies: 2 };
const d = (die: 4 | 6 | 8 | 10 | 12) => ({ die });
const riot = { key: 'worn:Riot shield', name: 'Riot shield', parry: 3, cover: -4 };
const two = (a: Parameters<typeof joins>[1] = {}, b: Parameters<typeof joins>[1] = {}) =>
	new Table(joins('Ada', a), joins('Boss', b, npc), joins('Raider', {}, extra));

describe('Push (SWADE p. 104)', () => {
	const push = (t: Table, more: Partial<RollInput> = {}) =>
		({ type: 'check', who: [t.id('Ada')], as: 'push', to: t.id('Boss'), ...more }) as RollInput;

	it('sends the foe back 1″, and it keeps its feet with Athletics', () => {
		const t = two();
		t.roll(push(t), 5, 2, 4, 2);
		expect(t.check.rolls[0]).toMatchObject({ trait: 'strength', total: 5, raises: 0 });
		expect(t.check.against![0]).toMatchObject({ trait: 'strength', total: 4 });
		t.roll({ type: 'accept' });
		expect(t.said).toContain('back up to 1″');
		expect(t.who('Boss').owes).toEqual([{ roll: 'footing' }]);
		t.roll({ type: 'check', who: [t.id('Boss')], as: 'footing' }, 4, 2);
		t.roll({ type: 'accept' });
		expect(t.state('Boss').prone).toBe(false);
		expect(t.who('Boss').owes).toEqual([]);
	});
	it('goes 2″ with a raise, and the Athletics roll is at −2', () => {
		const t = two();
		t.roll(push(t), 6, 3, 2, 4, 2);
		t.roll({ type: 'accept' });
		expect(t.said).toContain('back up to 2″');
		t.roll({ type: 'check', who: [t.id('Boss')], as: 'footing' }, 5, 2);
		expect(t.check.rolls[0]).toMatchObject({ total: 3, raises: -1 });
		t.roll({ type: 'accept' });
		expect(t.state('Boss').prone).toBe(true);
	});
	it('has to beat the foe, who wins a tie (p. 88)', () => {
		const t = two();
		t.roll(push(t), 5, 2, 5, 2);
		t.roll({ type: 'accept' });
		expect(t.said).toContain('stands its ground');
		expect(t.who('Boss').owes).toEqual([]);
	});
	it('doubles the distance for a larger Scale, not a larger Size', () => {
		for (const [size, far] of [
			[3, 1],
			[4, 2]
		] as const) {
			const t = two({ size });
			t.roll(push(t), 5, 2, 4, 2);
			t.roll({ type: 'accept' });
			expect(t.said).toContain(`back up to ${far}″`);
		}
	});
	it('adds 2 for a run and each side its shield, while it has one', () => {
		const t = two({ shield: { ...riot, parry: 1 } }, { shield: riot });
		t.roll(push(t, { ran: true } as Partial<RollInput>), 5, 2, 4, 2);
		expect(t.check.rolls[0]!.total).toBe(8);
		expect(t.check.against![0]!.total).toBe(7);
		t.roll({ type: 'close' });
		t.change('Boss', { faults: { [riot.key]: 'dropped' } });
		t.roll(push(t), 5, 2, 4, 2);
		expect(t.check.against![0]!.total).toBe(4);
	});
	it('is made with Strength or Athletics, whichever suits each better', () => {
		const deft = { skills: { ...sheet().skills, athletics: { name: 'Athletics', die: d(10) } } };
		const t = two(deft, deft);
		t.roll(push(t), 5, 2, 4, 2);
		expect(t.check.rolls[0]!.trait).toBe('athletics');
		expect(t.check.against![0]!.trait).toBe('athletics');
		t.roll({ type: 'close' });
		t.roll(
			push(t, { trait: 'strength', resist: 'strength' } as Partial<RollInput>),
			...[5, 2, 4, 2]
		);
		expect(t.check.rolls[0]!.trait).toBe('strength');
		t.roll({ type: 'close' });
		expect(() => t.roll(push(t, { trait: 'shooting' } as Partial<RollInput>))).toThrow(/p\. 104/);
	});
	it('warns of a foe more than two Sizes larger, and leaves it to the GM', () => {
		const t = two({}, { size: 3 });
		t.roll(push(t), 5, 2, 4, 2);
		expect(t.check.notes.join()).toContain('two Sizes larger');
		const u = two({}, { size: 2 });
		u.roll(push(u), 5, 2, 4, 2);
		expect(u.check.notes).toEqual([]);
	});
	it('asks nothing of a foe already Prone, and the GM may let a roll go', () => {
		const t = two();
		t.change('Boss', { prone: true });
		t.roll(push(t), 5, 2, 4, 2);
		t.roll({ type: 'accept' });
		expect(t.who('Boss').owes).toEqual([]);
		t.change('Boss', { prone: false });
		t.roll(push(t), 5, 2, 4, 2);
		t.roll({ type: 'accept' });
		t.roll({ type: 'forgo', id: t.id('Boss'), owed: 0 });
		expect(t.who('Boss').owes).toEqual([]);
		expect(() => t.roll({ type: 'check', who: [t.id('Boss')], as: 'footing' })).toThrow(/owes/);
	});
	it('may be rolled again with a Benny, by either side', () => {
		const t = two();
		t.roll(push(t), 5, 2, 4, 2);
		t.roll({ type: 'accept' });
		t.roll({ type: 'check', who: [t.id('Boss')], as: 'footing' }, 2, 3);
		t.roll({ type: 'reroll', roll: 0, paidBy: t.id('Boss') }, 5, 3);
		t.roll({ type: 'accept' });
		expect(t.state('Boss')).toMatchObject({ prone: false, bennies: 1 });
	});
});

describe('what is done to the Vulnerable is done at +2 (SWADE p. 100)', () => {
	it('helps a Test, a grapple and a Push, and breaking free only if the GM says so', () => {
		const t = two();
		t.change('Boss', { vulnerable: true });
		const [a, b] = [t.id('Ada'), t.id('Boss')];
		for (const as of ['test', 'grapple', 'push'] as const) {
			const with_ = as === 'grapple' ? {} : { trait: 'athletics' };
			t.roll({ type: 'check', who: [a], as, to: b, ...with_ }, 3, 2, 1, 2);
			expect(t.check.rolls[0]!.total, as).toBe(5);
			t.roll({ type: 'close' });
		}
		t.change('Ada', { entangled: true });
		t.roll({ type: 'check', who: [a], as: 'free', to: b }, 5, 2, 1, 2);
		// Entangled is Distracted, and nothing more.
		expect(t.check.rolls[0]!.total).toBe(3);
		t.roll({ type: 'close' });
		t.roll({ type: 'check', who: [a], as: 'free', to: b, flip: ['exposed'] }, 5, 2, 1, 2);
		expect(t.check.rolls[0]!.total).toBe(5);
	});
});

describe('Disarm (SWADE p. 100)', () => {
	const at = (t: Table, more: object, arm = 'M4|'): RollInput => ({
		type: 'attack',
		by: [t.id('Ada')],
		arm,
		at: [{ id: t.id('Boss'), ...more }]
	});
	const grip = (t: Table, gear?: string): RollInput => ({
		type: 'check',
		who: [t.id('Boss')],
		as: 'grip',
		...(gear ? { gear } : {})
	});

	it('hit in the hand and Shaken, it rolls Strength at −4 or drops the weapon', () => {
		const t = two();
		t.roll(at(t, { called: 'hand' }), 7, 2);
		expect(t.attack.shots[0]).toMatchObject({ total: 4 - 1, raises: -1 });
		t.roll({ type: 'close' });
		t.roll(at(t, { called: 'hand' }), 8, 1, 2);
		t.roll({ type: 'damage', shots: [0] }, 3, 3);
		t.roll({ type: 'take', shots: [0] });
		expect(t.state('Boss')).toMatchObject({ shaken: true, wounds: 0 });
		expect(t.who('Boss').owes).toEqual([{ roll: 'grip', value: -4 }]);
		// The GM says what was in that hand.
		expect(() => t.roll(grip(t))).toThrow(/in its hand/);
		t.roll(grip(t, 'M4'), 5, 2);
		expect(t.check.rolls[0]!.total).toBe(1);
		t.roll({ type: 'accept' });
		expect(t.state('Boss').faults).toEqual({ M4: 'dropped' });
		expect(t.who('Boss').owes).toEqual([]);
		// Neither the rifle nor its butt is of any use on the ground.
		for (const arm of ['M4|', 'Rifle butt|'])
			expect(() =>
				t.roll({ type: 'attack', by: [t.id('Boss')], arm, at: [{ id: t.id('Ada') }] })
			).toThrow(/dropped/);
	});
	it('hit in the arm it is −2, with the penalty for the Wound it just took', () => {
		const t = two();
		t.roll(at(t, { called: 'arm' }), 7, 2);
		t.roll({ type: 'damage', shots: [0] }, 5, 4);
		t.roll({ type: 'take', shots: [0] });
		expect(t.state('Boss').wounds).toBe(1);
		t.roll(grip(t, 'M4'), 6, 1, 2);
		expect(t.check.rolls[0]!.total).toBe(7 - 2 - 1);
		t.roll({ type: 'accept' });
		expect(t.state('Boss').faults).toEqual({});
	});
	it('asks for no roll after a leg, no harm, or a foe brought down', () => {
		const t = two();
		t.roll(at(t, { called: 'leg' }), 7, 2);
		t.roll({ type: 'damage', shots: [0] }, 3, 3);
		t.roll({ type: 'take', shots: [0] });
		expect(t.who('Boss').owes).toEqual([]);
		t.roll(at(t, { called: 'arm' }), 7, 2);
		t.roll({ type: 'damage', shots: [0] }, 1, 2);
		t.roll({ type: 'take', shots: [0] });
		expect(t.who('Boss').owes).toEqual([]);
		t.roll(
			{
				type: 'attack',
				by: [t.id('Ada')],
				arm: 'M4|',
				at: [{ id: t.id('Raider'), called: 'arm' }]
			},
			...[7, 2]
		);
		t.roll({ type: 'damage', shots: [0] }, 5, 5);
		t.roll({ type: 'take', shots: [0] });
		expect(t.state('Raider').incapacitated).toBe(true);
		expect(t.who('Raider').owes).toEqual([]);
	});
	it('aims at a pistol at −4 and at a rifle at −2 (p. 99)', () => {
		const t = two();
		t.roll(at(t, { called: 'weapon', item: 'M4' }), 7, 2);
		expect(t.attack.shots[0]!.total).toBe(5);
		t.roll({ type: 'close' });
		t.roll(at(t, { called: 'weapon', item: 'Glock' }), 7, 2);
		expect(t.attack.shots[0]!.total).toBe(3);
		t.roll({ type: 'close' });
		expect(() => t.roll(at(t, { called: 'weapon' }))).toThrow(/which weapon/);
	});
	it('hit, the weapon takes damage with no Aces and no raise die, then a Strength roll', () => {
		const t = two();
		// 8 and 4 is 12, less 2 for its size: a raise.
		t.roll(at(t, { called: 'weapon', item: 'M4' }), 8, 4, 2);
		expect(t.attack.shots[0]!.raises).toBe(1);
		// The 8 is not rolled again, and there is no d6 for the raise.
		t.roll({ type: 'damage', shots: [0] }, 8, 1);
		expect(t.attack.shots[0]!.damage).toMatchObject({ total: 9, toughness: 9, armor: 0 });
		t.roll({ type: 'take', shots: [0] });
		expect(t.state('Boss')).toMatchObject({ faults: { M4: 'broken' }, shaken: false, wounds: 0 });
		expect(t.who('Boss').owes).toEqual([]);
	});
	it('short of breaking, its owner has to reach the damage to keep hold', () => {
		const run = (...dice: number[]) => {
			const t = two();
			t.roll(at(t, { called: 'weapon', item: 'M4' }), 7, 2);
			expect(() => t.roll({ type: 'soak', shot: 0, paidBy: 'free' })).toThrow();
			t.roll({ type: 'damage', shots: [0] }, 3, 2);
			expect(() => t.roll({ type: 'soak', shot: 0, paidBy: 'free' })).toThrow(/no Wounds/);
			t.roll({ type: 'take', shots: [0] });
			expect(t.who('Boss').owes).toEqual([{ roll: 'grip', tn: 5, gear: 'M4' }]);
			t.roll(grip(t), ...dice);
			t.roll({ type: 'accept' });
			return t;
		};
		expect(run(4, 2).state('Boss').faults).toEqual({ M4: 'dropped' });
		expect(run(5, 2).state('Boss').faults).toEqual({});
	});
	it('a hatchet is Toughness 8, and a fist can be hit but not dropped', () => {
		const t = two({}, { arms: [hatchet] });
		// The Drop finds nothing vital in it: +4 to hit, and none to the damage.
		t.roll(at(t, { called: 'weapon', item: 'Hatchet', drop: true }), 7, 2);
		t.roll({ type: 'damage', shots: [0] }, 4, 4);
		expect(t.attack.shots[0]!.damage).toMatchObject({ total: 8, toughness: 8 });
		t.roll({ type: 'take', shots: [0] });
		expect(t.state('Boss').faults).toEqual({ Hatchet: 'broken' });
		const bare = two({}, { arms: [{ ...hatchet, gear: undefined, natural: true }] });
		bare.roll(at(bare, { called: 'hand' }), 8, 1, 2);
		bare.roll({ type: 'damage', shots: [0] }, 3, 3);
		bare.roll({ type: 'take', shots: [0] });
		expect(bare.who('Boss').owes).toEqual([]);
	});
	it('reminds the GM of gear that is built in (SFC p. 116)', () => {
		const t = two({}, { traits: [trait('integrated-gear')] });
		t.roll(at(t, { called: 'weapon', item: 'M4' }), 7, 2);
		t.roll({ type: 'damage', shots: [0] }, 3, 2);
		t.roll({ type: 'take', shots: [0] });
		t.roll(grip(t), 5, 2);
		expect(t.check.notes.join()).toContain('Integrated Gear');
	});
});

describe('Finishing Move (SWADE p. 101)', () => {
	const end = (t: Table, by: string, to: string, arm = 'M4|'): RollInput => ({
		type: 'finish',
		by: t.id(by),
		to: t.id(to),
		arm
	});
	it('kills the helpless with no roll, and spends the round', () => {
		const t = two();
		t.change('Boss', { incapacitated: true, bleedingOut: true });
		t.roll(end(t, 'Ada', 'Boss'));
		expect(t.state('Boss')).toMatchObject({ dead: true, bleedingOut: false });
		expect(t.state('Ada').guns['M4|M4']!.loaded).toBe(29);
		expect(t.said).toContain('Finishing Move');
		expect(() => t.roll(end(t, 'Ada', 'Boss'))).toThrow(/dead already/);
	});
	it('takes somebody who can act, and a lethal weapon that works', () => {
		const t = two();
		expect(() => t.roll(end(t, 'Ada', 'Ada'))).toThrow();
		t.change('Ada', { faults: { M4: 'dropped' } });
		expect(() => t.roll(end(t, 'Ada', 'Raider'))).toThrow(/dropped/);
		t.change('Ada', { incapacitated: true });
		expect(() => t.roll(end(t, 'Ada', 'Raider', 'Hatchet|'))).toThrow(/Incapacitated/);
	});
});
