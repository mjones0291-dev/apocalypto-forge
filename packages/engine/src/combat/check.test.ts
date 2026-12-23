import { describe, expect, it } from 'vitest';
import type { RollInput } from './matter.ts';
import { healedTo } from './state.ts';
import { extra, joins, m4, sheet, Table, trait } from './test-table.ts';

const npc = { kind: 'npc' as const, bennies: 2 };
const d = (die: 4 | 6 | 8 | 10 | 12) => ({ die });

describe('Forewarning (HC p. 61)', () => {
	const seer = joins('Ada', { traits: [trait('forewarning')] });
	const warn = (t: Table, by: string, on: string, ...top: string[]) =>
		t.do(
			{ type: 'forewarn', by: t.id(by), unit: t.who(on).unit, typed: top[0] as 'KS' },
			undefined
		);

	it('costs a Benny and replaces the card, whatever comes', () => {
		const t = new Table(seer, joins('Boss', {}, npc));
		t.deal('2C', 'KS');
		warn(t, 'Ada', 'Boss', '3D');
		const unit = t.fight.units.find((u) => u.id === t.who('Boss').unit)!;
		expect(unit.card).toBe('3D');
		expect(t.state('Ada').bennies).toBe(2);
		expect(t.fight.used).toContain('KS');
		// The foe may buy another card in its turn, and keeps the best of what it has now.
		t.do({ type: 'card', unit: unit.id, typed: '9H', paidBy: t.id('Boss') });
		expect(t.fight.units.find((u) => u.id === unit.id)!.card).toBe('9H');
	});

	it('never takes a Joker, an ally, or a card already played', () => {
		const t = new Table(seer, joins('Cody'), joins('Boss', {}, npc), joins('Raider', {}, extra));
		t.deal('2C', '4C', 'RJ', 'KS');
		expect(() => warn(t, 'Ada', 'Boss')).toThrow(/Joker/);
		expect(() => warn(t, 'Ada', 'Cody')).toThrow(/foes/);
		expect(() => warn(t, 'Cody', 'Raider')).toThrow(/does not have/);
		t.do({ type: 'next' });
		t.do({ type: 'next' });
		expect(() => warn(t, 'Ada', 'Raider')).toThrow(/already acted/);
	});

	it('gives the foe the Joker it draws, Bennies and all', () => {
		const t = new Table(seer, joins('Boss', {}, npc));
		t.deal('2C', 'KS');
		const { bennies } = t.state('Boss');
		warn(t, 'Ada', 'Boss', 'BJ');
		expect(t.state('Boss').bennies).toBe(bennies + 1);
	});
});

describe('Power Surge (p. 48)', () => {
	const mage = joins('Ada', { traits: [trait('power-surge')] }, { powerPoints: 20 });
	it('gives back 10 Power Points with a Joker, up to its maximum', () => {
		const t = new Table(mage, joins('Boss', {}, npc));
		t.change('Ada', { powerPoints: 3 });
		t.deal('RJ', 'KS');
		expect(t.state('Ada').powerPoints).toBe(13);
		expect(t.said).toContain('Power Surge: Ada is back to 13');
		const over = () => [1, 2].forEach(() => t.do({ type: 'next' }));
		over();
		t.deal('RJ', 'KS');
		expect(t.state('Ada').powerPoints).toBe(20);
		over();
		t.deal('2C', 'KS');
		t.change('Ada', { powerPoints: 1 });
		t.do({ type: 'card', unit: t.who('Ada').unit, typed: 'BJ' });
		expect(t.state('Ada').powerPoints).toBe(11);
	});
	it('is only for whoever has the Edge and the Joker', () => {
		const t = new Table(mage, joins('Boss', {}, { ...npc, powerPoints: 20 }));
		t.change('Ada', { powerPoints: 3 });
		t.change('Boss', { powerPoints: 3 });
		t.deal('2C', 'RJ');
		expect([t.state('Ada').powerPoints, t.state('Boss').powerPoints]).toEqual([3, 3]);
	});
});

describe('recovering', () => {
	const roll = (t: Table, as: Extract<RollInput, { type: 'check' }>['as'], ...dice: number[]) => {
		t.roll({ type: 'check', who: [t.id('Ada')], as }, ...dice);
		t.roll({ type: 'accept' });
	};
	it('shakes it off with Spirit, or with a Benny (p. 94)', () => {
		const t = new Table(joins('Ada', { traits: [trait('combat-reflexes')] }));
		t.change('Ada', { shaken: true });
		roll(t, 'unshake', 1, 2);
		expect(t.state('Ada').shaken).toBe(false);
		t.change('Ada', { shaken: true });
		t.roll({ type: 'unshake', id: t.id('Ada'), paidBy: t.id('Ada') });
		expect(t.state('Ada')).toMatchObject({ shaken: false, bennies: 2 });
		expect(() => roll(t, 'unshake')).toThrow(/not Shaken/);
	});
	it('comes round from being Stunned, all at once with a raise (p. 106)', () => {
		const t = new Table(joins('Ada'));
		t.change('Ada', { stunned: true });
		expect(t.state('Ada').prone).toBe(true);
		// Stunned is Distracted too: −2.
		t.roll({ type: 'check', who: [t.id('Ada')], as: 'unstun' }, 5, 2);
		const mods = t.check.rolls[0]!.mods.map((m) => m.reason);
		t.roll({ type: 'accept' });
		expect(mods).toEqual(['Distracted']);
		expect(t.state('Ada').stunned).toBe(true);
		roll(t, 'unstun', 3, 6, 4);
		expect(t.state('Ada')).toMatchObject({ stunned: false, vulnerable: false });
	});
	it('dies of Bleeding Out, or steadies with a raise (p. 95)', () => {
		const t = new Table(joins('Ada'));
		t.change('Ada', { wounds: 3, incapacitated: true, bleedingOut: true });
		roll(t, 'bleeding', 6, 5, 2);
		expect(t.state('Ada')).toMatchObject({ bleedingOut: false, dead: false });
		t.change('Ada', { bleedingOut: true });
		roll(t, 'bleeding', 4, 2);
		expect(t.state('Ada').dead).toBe(true);
	});
	it('regenerates, and only what does', () => {
		const t = new Table(joins('Ada', { traits: [trait('regeneration-fast')] }), joins('Cody'));
		t.change('Ada', { wounds: 1 });
		roll(t, 'regenerate', 5, 2);
		expect(t.state('Ada').wounds).toBe(0);
		t.change('Cody', { wounds: 1 });
		expect(() => t.roll({ type: 'check', who: [t.id('Cody')], as: 'regenerate' })).toThrow(
			/does not regenerate/
		);
	});
	it('a wounded friend is treated, and comes round (p. 96)', () => {
		const t = new Table(joins('Ada', { traits: [trait('healer')] }), joins('Cody'));
		t.change('Cody', { wounds: 3, incapacitated: true, bleedingOut: true });
		const heal = (...dice: number[]) => {
			t.roll({ type: 'check', who: [t.id('Ada')], as: 'heal', to: t.id('Cody') }, ...dice);
			t.roll({ type: 'accept' });
		};
		heal(2, 1);
		expect(t.state('Cody')).toMatchObject({ wounds: 3, bleedingOut: false, incapacitated: true });
		heal(6, 1, 1);
		expect(t.state('Cody')).toMatchObject({ wounds: 1, incapacitated: false });
		heal(1, 1);
		expect(t.state('Cody').wounds).toBe(2);
	});
});

const mage = joins(
	'Ada',
	{
		caster: {
			background: 'blessed',
			skill: 'faith',
			die: d(8),
			untrained: false,
			places: [
				{ place: 'In the wild', modifier: 0 },
				{ place: 'Among iron and electronics', modifier: -2 }
			],
			military: -2,
			powers: ['bolt', 'blast', 'stun', 'puppet', 'healing', 'relief'].map((id) => ({
				id,
				name: id[0]!.toUpperCase() + id.slice(1),
				pp: '1',
				range: 'Smarts',
				duration: '5'
			}))
		}
	},
	{ powerPoints: 10 }
);
const cast = (t: Table, more: object, ...dice: number[]) =>
	t.roll({ type: 'cast', by: t.id('Ada'), cost: 2, ...more } as RollInput, ...dice);

describe('an injury goes when all Wounds are healed, but not a permanent one (p. 95)', () => {
	const hurt = [
		{ name: 'Leg: Slow (until healed)' },
		{ name: 'Arm: useless (a day)' },
		{ name: 'Head, Hideous Scar: Ugly (Major) (permanent)' },
		{ name: 'something the GM wrote' }
	];
	const last = hurt.slice(2);
	const injured = (wounds: number) => {
		const t = new Table(
			joins('Eve', { traits: [trait('healer')] }),
			joins('Cody', { traits: [trait('regeneration-fast')] }),
			mage
		);
		t.change('Cody', { wounds, injuries: hurt });
		return t;
	};
	it('by a Healing roll', () => {
		const t = injured(2);
		for (const [die, left] of [
			[4, hurt],
			[4, last]
		] as const) {
			t.roll({ type: 'check', who: [t.id('Eve')], as: 'heal', to: t.id('Cody') }, die, 1);
			t.roll({ type: 'accept' });
			expect(t.state('Cody').injuries).toEqual(left);
		}
	});
	it('by the healing power', () => {
		const t = injured(1);
		cast(t, { power: 'healing', cost: 3, on: [t.id('Cody')] }, 5, 2);
		t.roll({ type: 'accept' });
		expect(t.state('Cody')).toMatchObject({ wounds: 0, injuries: last });
	});
	it('by regeneration', () => {
		const t = injured(1);
		t.roll({ type: 'check', who: [t.id('Cody')], as: 'regenerate' }, 5, 1);
		t.roll({ type: 'accept' });
		expect(t.state('Cody')).toMatchObject({ wounds: 0, injuries: last });
	});
	it('and by hand', () => {
		const s = injured(2).state('Cody');
		expect(healedTo(s, 1)).toEqual({ wounds: 1 });
		expect(healedTo(s, 0)).toEqual({ wounds: 0, injuries: last });
	});
});

describe('Tests, Support and grapples', () => {
	const two = () => new Table(joins('Ada'), joins('Boss', {}, npc));
	it('a Test is opposed, a tie is the defender’s, and a raise Shakes (p. 108)', () => {
		const t = two();
		const taunt = (...dice: number[]) => {
			t.roll(
				{
					type: 'check',
					who: [t.id('Ada')],
					as: 'test',
					trait: 'intimidation',
					to: t.id('Boss'),
					effect: 'vulnerable'
				},
				...dice
			);
			t.roll({ type: 'accept' });
		};
		taunt(5, 2, 5, 3);
		expect(t.state('Boss')).toMatchObject({ vulnerable: false, shaken: false });
		taunt(5, 2, 4, 3);
		expect(t.state('Boss')).toMatchObject({ vulnerable: true, shaken: false });
		taunt(6, 3, 2, 5, 3);
		expect(t.state('Boss')).toMatchObject({ vulnerable: true, shaken: true });
	});
	it('Support helps the roll it is for, once, and never by more than 4 (p. 106)', () => {
		const t = new Table(
			joins('Ada'),
			joins('Bea'),
			joins('Cody'),
			joins('Dee'),
			joins('Boss', {}, npc)
		);
		for (const who of ['Bea', 'Cody', 'Dee']) {
			t.roll(
				{
					type: 'check',
					who: [t.id(who)],
					as: 'support',
					trait: 'shooting',
					for: [t.id('Ada')],
					forTrait: 'shooting'
				},
				8,
				1,
				2
			);
			t.roll({ type: 'accept' });
		}
		expect(t.who('Ada').boosts.map((b) => b.value)).toEqual([2, 2]);
		const shoot = () =>
			t.roll({ type: 'attack', by: [t.id('Ada')], arm: m4.key, at: [{ id: t.id('Boss') }] }, 3, 2);
		shoot();
		expect(t.attack.shots[0]!.total).toBe(7);
		t.roll({ type: 'waive', shots: [0] });
		shoot();
		expect(t.attack.shots[0]!.total).toBe(3);
	});
	it('grapples, crushes and breaks free (p. 101)', () => {
		const t = two();
		const [a, b] = [t.id('Ada'), t.id('Boss')];
		t.roll({ type: 'check', who: [a], as: 'grapple', to: b }, 5, 2, 3, 2);
		t.roll({ type: 'accept' });
		expect(t.state('Boss')).toMatchObject({ entangled: true, bound: false });
		t.roll({ type: 'check', who: [a], as: 'grapple', to: b }, 5, 2, 4, 2);
		t.roll({ type: 'accept' });
		// Entangled is Distracted: the foe's 4 is a 2.
		expect(t.state('Boss')).toMatchObject({ entangled: false, bound: true });
		expect(t.state('Ada').vulnerable).toBe(true);
		t.roll({ type: 'check', who: [a], as: 'crush', to: b }, 5, 2, 4, 2);
		t.roll({ type: 'accept' });
		expect(t.attack.shots[0]).toMatchObject({ to: b, raises: 0 });
		t.roll({ type: 'damage', shots: [0] }, 5);
		t.roll({ type: 'take', shots: [0] });
		expect(t.state('Boss').shaken).toBe(true);
		t.roll({ type: 'check', who: [b], as: 'free', to: a }, 5, 2, 1, 2);
		// 5 less 2 is a failure.
		t.roll({ type: 'accept' });
		expect(t.state('Boss').bound).toBe(true);
		t.roll({ type: 'check', who: [b], as: 'free', to: a }, 6, 1, 2, 1, 2);
		t.roll({ type: 'accept' });
		expect(t.state('Boss')).toMatchObject({ bound: false, entangled: true });
	});
	it('one roll with a Wild Die may stand for a group of Extras (p. 89)', () => {
		const t = new Table(joins('Raider', {}, extra, { count: 3 }));
		const who = [1, 2, 3].map((n) => t.id(`Raider ${n}`));
		for (const id of who) t.do({ type: 'change', id, patch: { shaken: true } });
		t.roll({ type: 'check', who, as: 'unshake', group: true }, 2, 5);
		t.roll({ type: 'accept' });
		expect(t.fight.combatants.every((c) => !c.state.shaken)).toBe(true);
	});
});

describe('Fear (p. 124)', () => {
	const scare = (t: Table, table: number | undefined, ...dice: number[]) => {
		t.roll({ type: 'check', who: [t.id('Ada')], as: 'fear', to: t.id('Horror') }, ...dice);
		t.roll({ type: 'accept', ...(table ? { typed: { table } } : {}) });
	};
	const horror = joins('Horror', { traits: [trait('fear', { n: -2 })] }, npc);

	it('takes the creature’s modifier from the roll and adds it to the table', () => {
		for (const [table, want] of [
			[1, { conditions: [{ name: 'Adrenaline: +2 to Trait and damage rolls', turns: 1 }] }],
			[4, { distracted: true }],
			[7, { vulnerable: true }],
			[10, { shaken: true }],
			[11, { stunned: true }],
			[12, { conditions: [{ name: 'Frightened: Hesitant for the rest of the fight' }] }],
			[14, { shaken: true, conditions: [{ name: 'Panicked' }] }],
			[17, { conditions: [{ name: 'Minor Phobia' }] }],
			[19, { conditions: [{ name: 'Major Phobia' }] }]
		] as const) {
			const t = new Table(joins('Ada'), horror);
			scare(t, table, 5, 2);
			expect(t.state('Ada'), String(table)).toMatchObject(want);
		}
	});
	it('Panics an Extra, and does nothing to the Fearless', () => {
		const t = new Table(joins('Ada', {}, extra), horror);
		scare(t, undefined, 3);
		expect(t.state('Ada').conditions).toEqual([{ name: 'Panicked' }]);
		const u = new Table(joins('Ada', { traits: [trait('fearless')] }), horror);
		expect(() => scare(u, undefined)).toThrow(/Fearless/);
	});
	it('an Adrenaline Surge is as good as a Joker for a turn', () => {
		const t = new Table(joins('Ada'), horror);
		scare(t, 1, 5, 2);
		t.roll({ type: 'attack', by: [t.id('Ada')], arm: m4.key, at: [{ id: t.id('Horror') }] }, 3, 1);
		expect(t.attack.shots[0]!.total).toBe(5);
	});
});

describe('powers', () => {
	it('a Bolt is an attack: its cost, its damage, and Arcane Resistance', () => {
		const t = new Table(mage, joins('Boss', { traits: [trait('arcane-resistance')] }, npc));
		cast(t, { power: 'bolt', at: [{ id: t.id('Boss') }], damage: '2d6', place: 1 }, 8, 2, 3);
		expect(t.attack.shots[0]).toMatchObject({ total: 6, raises: 0 });
		expect(t.state('Ada').powerPoints).toBe(8);
		t.roll({ type: 'damage', shots: [0] }, 5, 4);
		expect(t.attack.shots[0]!.damage!.total).toBe(7);
	});
	it('a failure costs a point, and a reroll that works costs the rest', () => {
		const t = new Table(mage, joins('Boss', {}, npc));
		cast(t, { power: 'bolt', at: [{ id: t.id('Boss') }], damage: '2d6' }, 3, 2);
		expect(t.state('Ada').powerPoints).toBe(9);
		t.roll({ type: 'reroll', roll: 0, paidBy: t.id('Ada') }, 5, 2);
		expect(t.state('Ada').powerPoints).toBe(8);
	});
	it('a Critical Failure is Backlash (p. 151)', () => {
		const t = new Table(mage, joins('Boss', {}, npc));
		cast(t, { power: 'bolt', at: [{ id: t.id('Boss') }], damage: '2d6' }, 1, 1);
		t.roll({ type: 'mishap', by: t.id('Ada') });
		expect(t.state('Ada')).toMatchObject({ fatigue: 1, powerPoints: 9 });
	});
	it('short of Power Points: −1 for each, and a failure is a Critical Failure (p. 150)', () => {
		const t = new Table(mage, joins('Boss', {}, npc));
		t.change('Ada', { powerPoints: 1 });
		const ask = { power: 'bolt', at: [{ id: t.id('Boss') }], damage: '2d6' };
		expect(() => cast(t, ask)).toThrow(/1 Power Points/);
		cast(t, { ...ask, short: 1 }, 4, 2);
		expect(t.attack.mishaps).toEqual([t.id('Ada')]);
	});
	it('a Blast has a template, and one roll', () => {
		const t = new Table(mage, joins('Raider', {}, extra, { count: 2 }));
		const who = [t.id('Raider 1'), t.id('Raider 2')];
		cast(t, { power: 'blast', cost: 3, at: [{ id: who[0] }], damage: '2d6 MBT' }, 5, 2);
		t.roll({ type: 'catch', who });
		t.roll({ type: 'damage', shots: [0, 1] }, 3, 4, 1, 2);
		t.roll({ type: 'take', shots: [0, 1] });
		expect(t.state('Raider 1').shaken).toBe(true);
		expect(t.state('Raider 2').shaken).toBe(false);
	});
	it('any other power leaves a condition, unless it is resisted', () => {
		const t = new Table(mage, joins('Raider', {}, extra, { count: 2 }));
		const on = [t.id('Raider 1'), t.id('Raider 2')];
		cast(t, { power: 'puppet', on, resist: 'spirit', turns: 5 }, 5, 2, 4, 5);
		t.roll({ type: 'accept' });
		expect(t.state('Raider 1').conditions).toEqual([{ name: 'Puppet', turns: 5 }]);
		expect(t.state('Raider 2').conditions).toEqual([]);
	});
	it('Stun is saved against 4, at −2 when cast with a raise (p. 168)', () => {
		const t = new Table(mage, joins('Raider', {}, extra, { count: 2 }));
		const on = [t.id('Raider 1'), t.id('Raider 2')];
		// 4 and 5 beat a 4, but the raise makes them 2 and 3.
		cast(t, { power: 'stun', on, resist: 'vigor', save: true }, 8, 1, 2, 4, 5);
		t.roll({ type: 'accept' });
		expect(on.map((_, i) => t.state(`Raider ${i + 1}`).stunned)).toEqual([true, true]);
	});
	it('Healing takes away a Wound, or two with a raise (p. 162)', () => {
		const t = new Table(mage, joins('Cody'));
		t.change('Cody', { wounds: 3, incapacitated: true, bleedingOut: true });
		cast(t, { power: 'healing', cost: 3, on: [t.id('Cody')] }, 5, 2);
		t.roll({ type: 'accept' });
		expect(t.state('Cody')).toMatchObject({ wounds: 2, incapacitated: false, bleedingOut: false });
		cast(t, { power: 'healing', cost: 3, on: [t.id('Cody')] }, 8, 1, 2);
		t.roll({ type: 'accept' });
		expect(t.state('Cody').wounds).toBe(0);
	});
});

describe('the table between steps', () => {
	it('a round does not move on with a hit undecided', () => {
		const t = new Table(joins('Ada'), joins('Boss', {}, npc));
		t.deal('KS', '2C');
		t.roll({ type: 'attack', by: [t.id('Ada')], arm: m4.key, at: [{ id: t.id('Boss') }] }, 5, 2);
		expect(() => t.do({ type: 'next' })).toThrow(/Finish/);
		expect(() =>
			t.roll({ type: 'attack', by: [t.id('Ada')], arm: m4.key, at: [{ id: t.id('Boss') }] })
		).toThrow(/Finish/);
		t.roll({ type: 'close' });
		t.do({ type: 'next' });
		expect(t.fight.matter).toBeNull();
	});
	it('a fight saved before attacks were rolled still opens, and asks for the sheet', () => {
		const t = new Table(joins('Ada'), joins('Boss', {}, npc));
		const join = t.steps[0] as Extract<(typeof t.steps)[number], { type: 'join' }>;
		delete join.fighters;
		for (const c of join.combatants)
			for (const k of ['used', 'posture', 'boosts', 'owes', 'gained'] as const) delete c[k];
		for (const c of join.combatants) {
			delete (c.state as Partial<typeof c.state>).plates;
			delete (c.state as Partial<typeof c.state>).faults;
		}
		t.deal('KS', '2C');
		t.do({ type: 'next' });
		expect(t.who('Ada')).toMatchObject({ used: {}, boosts: [], state: { faults: {}, plates: [] } });
		const shot = {
			type: 'attack',
			by: [t.id('Ada')],
			arm: m4.key,
			at: [{ id: t.id('Boss') }]
		} satisfies RollInput;
		expect(() => t.roll(shot)).toThrow(/sheet again/);
		for (const name of ['Ada', 'Boss'])
			t.do({
				type: 'sheet',
				characterId: name,
				version: 1,
				profile: t.who(name).profile,
				fighter: sheet()
			});
		t.roll(shot, 5, 2);
		expect(t.attack.shots[0]!.raises).toBe(0);
	});
});
