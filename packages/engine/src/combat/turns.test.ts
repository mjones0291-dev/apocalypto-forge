import { describe, expect, it } from 'vitest';
import type { Card } from './cards.ts';
import { playerAsk, PlayerRequest } from './player.ts';
import { leastCost, turnsOf } from './powers.ts';
import { roundOver } from './table.ts';
import { extra, joins, m4gun, Table, trait } from './test-table.ts';
import { playerView, replayWatched } from './watch.ts';

const magic = {
	caster: {
		background: 'blessed',
		skill: 'faith',
		die: { die: 8 as const },
		untrained: false,
		places: [
			{ place: 'In the wild', modifier: 0 },
			{ place: 'Among iron', modifier: -2 }
		],
		military: -2,
		powers: [
			['bolt', '1', 'I'],
			['blast', '3', 'I'],
			['stun', '2', 'I'],
			['healing', '3', 'I'],
			['smite', '2', '5']
		].map(([id, pp, duration]) => ({
			id: id!,
			name: id![0]!.toUpperCase() + id!.slice(1),
			pp: pp!,
			range: 'Smarts',
			duration: duration!
		}))
	}
};
type Made = Parameters<typeof joins>[1];
/** Ada's turn, then Ben's, the Raider's (shown as "a rider") and the Lurker's, who is hidden. */
const turn = (fighter: Made = {}, foe: Made = {}, lurks: Card = 'TS') => {
	const t = new Table(
		joins('Ada', fighter, { powerPoints: 10 }),
		joins('Ben'),
		joins('Raider', foe, extra),
		joins('Lurker', {}, extra)
	);
	const card = (name: string) => t.who(name).unit;
	t.do({
		type: 'deal',
		typed: {
			[card('Ada')]: 'KS',
			[card('Ben')]: 'QS',
			[card('Raider')]: 'JS',
			[card('Lurker')]: lurks
		}
	});
	t.do({ type: 'show', who: [{ ids: [t.id('Raider')], name: 'a rider' }] });
	t.do({ type: 'share', on: true });
	return t;
};
const view = (t: Table, own = 'Ada') => playerView(replayWatched(t.steps), new Set([own]));
const mine = (t: Table, own = 'Ada') => view(t, own).mine[0]!;
const play = (t: Table, what: PlayerRequest, ...dice: number[]) => {
	t.dice = dice;
	try {
		return t.do(
			playerAsk(replayWatched(t.steps), new Set(['Ada']), t.id('Ada'), PlayerRequest.parse(what))
		);
	} finally {
		t.dice = [];
	}
};
/** Everyone else has their turn. */
const rest = (t: Table) => {
	while (!roundOver(t.fight)) t.do({ type: 'next' });
};
const unit = (t: Table, name = 'Ada') => t.fight.units.find((u) => u.id === t.who(name).unit)!;

describe('Tests, Support and the like, by players', () => {
	it('a Test is one of their actions, and a success waits for the GM', () => {
		const t = turn();
		play(t, { do: 'declare', n: 2 });
		const test = { do: 'test', to: t.id('Raider'), trait: 'intimidation' } as const;
		play(t, { ...test, effect: 'vulnerable' }, 6, 1, 2, 2);
		expect(mine(t).roll).toMatchObject({
			text: 'to Test a rider',
			settle: false,
			plus: -2,
			opposed: true,
			again: true
		});
		expect(JSON.stringify(mine(t).roll)).not.toMatch(/Raider|against/);
		expect(mine(t).acts).toEqual({ of: 2, spent: 1, fixed: true });
	});
	it('a Test that fails may be bought again, or let stand', () => {
		const t = turn();
		const test = { do: 'test', to: t.id('Raider'), trait: 'intimidation' } as const;
		play(t, { ...test, effect: 'vulnerable' }, 2, 2, 2);
		expect(mine(t).roll).toMatchObject({ raises: -1, settle: true });
		expect(() => play(t, { do: 'end' })).toThrow('Settle your roll first.');
		play(t, { do: 'reroll' }, 5, 2);
		expect(mine(t).roll).toMatchObject({ raises: 0, settle: false });
		expect(() => play(t, { do: 'settle' })).toThrow('The GM takes it from here.');
		expect(() => play(t, { ...test, effect: 'vulnerable' })).toThrow(/used all your actions/);
		t.roll({ type: 'accept' });
		expect(t.state('Raider').vulnerable).toBe(true);
		expect(mine(t).roll).toBeUndefined();
		play(t, { do: 'end' });
	});
	it('go only to those they can see, and with what they have', () => {
		const t = turn();
		for (const to of [t.id('Lurker'), 'nobody'])
			for (const what of [
				{ do: 'test', to, trait: 'taunt', effect: 'distracted' },
				{ do: 'support', to, trait: 'shooting', with: 'battle' },
				{ do: 'grapple', to },
				{ do: 'push', to, trait: 'strength' },
				{ do: 'heal', to }
			] as const)
				expect(() => play(t, what)).toThrow('There is nobody like that here.');
		const to = t.id('Raider');
		expect(() => play(t, { do: 'grapple', to: t.id('Ada') })).toThrow('Pick somebody else.');
		for (const id of ['spirit', 'flying'])
			expect(() => play(t, { do: 'test', to, trait: id, effect: 'distracted' })).toThrow(
				'Pick a skill to Test with.'
			);
	});
	it('a Test with an arcane skill is resisted too', () => {
		const t = turn({ skills: { faith: { name: 'Faith', die: { die: 8 } } } });
		const test = { do: 'test', to: t.id('Raider'), trait: 'faith' } as const;
		play(t, { ...test, effect: 'distracted' }, 5, 2, 2);
		expect(t.check.against).toMatchObject([{ trait: 'spirit' }]);
		expect(mine(t).roll).toMatchObject({ opposed: true, settle: false });
	});
	it('Support helps the roll it names, and can be let stand', () => {
		const t = turn();
		play(t, { do: 'support', to: t.id('Ben'), trait: 'shooting', with: 'athletics' }, 5, 2);
		expect(mine(t).roll).toMatchObject({ text: 'to lend Support', settle: true, opposed: false });
		play(t, { do: 'settle' });
		expect(t.who('Ben').boosts).toMatchObject([{ value: 1, trait: 'shooting' }]);
		expect(view(t).deeds[0]!.text).toBe('Ada gave Support to Ben');
	});
	it('Grapple, Push and Healing', () => {
		const t = turn();
		play(t, { do: 'declare', n: 3 });
		t.change('Ben', { wounds: 1 });
		play(t, { do: 'heal', to: t.id('Ben') }, 6, 3, 1);
		expect(mine(t).roll).toMatchObject({ text: 'to treat Ben' });
		play(t, { do: 'settle' });
		const to = t.id('Raider');
		play(t, { do: 'push', to, trait: 'strength', ran: true }, 4, 1, 2);
		expect(t.check.rolls[0]!.mods).toContainEqual({ value: 2, reason: 'a running start' });
		t.roll({ type: 'close' });
		play(t, { do: 'grapple', to }, 3, 1, 2);
		expect(mine(t).acts!.spent).toBe(3);
	});
	it('running hinders them, and not what is free', () => {
		const t = turn();
		play(t, { do: 'move', how: 'ran' });
		play(t, { do: 'support', to: t.id('Ben'), trait: 'shooting', with: 'athletics' }, 5, 2);
		expect(t.check.rolls[0]!.mods).toEqual([{ value: -2, reason: 'Running' }]);
		t.roll({ type: 'close' });
		t.change('Ada', { shaken: true });
		play(t, { do: 'try', as: 'unshake' }, 5, 2);
		expect(t.check.rolls[0]!.mods).toEqual([]);
	});
	it('are counted while someone hidden is really acting', () => {
		const t = turn();
		t.do({ type: 'go', unit: t.who('Lurker').unit });
		expect(mine(t).turn).toBe('now');
		play(t, { do: 'support', to: t.id('Ben'), trait: 'shooting', with: 'athletics' }, 2, 2);
		expect(mine(t).acts!.spent).toBe(1);
	});
});

describe('getting over things, by players', () => {
	it('is tried once a turn, free, and only in their turn', () => {
		const t = turn();
		t.change('Ada', { shaken: true, stunned: true });
		expect(mine(t).tries.map((x) => [x.as, x.trait, x.free])).toEqual([
			['unstun', 'Vigor', true],
			['unshake', 'Spirit', true]
		]);
		play(t, { do: 'try', as: 'unstun' }, 2, 2);
		play(t, { do: 'settle' });
		expect(() => play(t, { do: 'try', as: 'unstun' })).toThrow('You have tried that this turn.');
		expect(mine(t).tries.map((x) => x.as)).toEqual(['unshake']);
		play(t, { do: 'try', as: 'unshake' }, 6, 1, 2);
		play(t, { do: 'settle' });
		expect(t.state('Ada')).toMatchObject({ shaken: false, stunned: true });
		expect(mine(t).acts!.spent).toBe(0);
		play(t, { do: 'end' });
		expect(mine(t).tries).toEqual([]);
		expect(() => play(t, { do: 'try', as: 'unstun' })).toThrow('It is not your turn.');
	});
	it('starts afresh with the next round', () => {
		const t = turn();
		t.change('Ada', { shaken: true });
		play(t, { do: 'try', as: 'unshake' }, 2, 2);
		play(t, { do: 'settle' });
		expect(mine(t).tries).toEqual([]);
		rest(t);
		t.do({ type: 'deal', typed: { [t.who('Ada').unit]: 'AS' } });
		expect(mine(t).tries).toMatchObject([{ as: 'unshake' }]);
	});
	it('and a roll to live when Bleeding Out', () => {
		const t = turn();
		t.change('Ada', { incapacitated: true, bleedingOut: true, shaken: true });
		expect(mine(t).tries).toMatchObject([{ as: 'bleeding' }]);
		play(t, { do: 'try', as: 'bleeding' }, 5, 2);
		play(t, { do: 'settle' });
		expect(t.state('Ada').dead).toBe(false);
	});
	it('breaking free, a jam and a Hasty Repair take an action', () => {
		const t = turn();
		play(t, { do: 'declare', n: 2 });
		t.change('Ada', { entangled: true, faults: { [m4gun.key]: 'jammed' } });
		expect(mine(t).tries).toMatchObject([
			{ as: 'free', free: false },
			{ as: 'unjam', gear: m4gun.key, name: 'M4' }
		]);
		expect(() => play(t, { do: 'try', as: 'free', from: t.id('Lurker') })).toThrow(/nobody/);
		play(t, { do: 'try', as: 'free', from: t.id('Raider') }, 2, 2, 5);
		expect(mine(t).roll).toMatchObject({ text: 'to break free', opposed: true, settle: true });
		play(t, { do: 'settle' });
		play(t, { do: 'try', as: 'unjam', gear: m4gun.key }, 8, 1, 2);
		play(t, { do: 'settle' });
		expect(t.state('Ada').faults).toEqual({});
		expect(mine(t).acts!.spent).toBe(2);
		expect(() => play(t, { do: 'try', as: 'patch' })).toThrow('There is nothing like that');
	});
});

describe('powers, by players', () => {
	it('cost at least what the book says, and last as long', () => {
		expect(leastCost({ id: 'bolt', pp: '1' })).toBe(1);
		expect(leastCost({ id: 'bolt', pp: '1' }, '3d6', 4)).toBe(5);
		expect(leastCost({ id: 'blast', pp: '3' }, '3d6 LBT')).toBe(6);
		expect(leastCost({ id: 'growth-shrink', pp: '2 per Size' })).toBe(2);
		expect(leastCost({ id: 'beast-friend', pp: 'special' })).toBe(1);
		expect(['5', '5/I', 'I/5', '5 min', '1 hour', 'I'].map(turnsOf)).toEqual([
			5,
			5,
			undefined,
			undefined,
			undefined,
			undefined
		]);
	});
	it('that do damage are attacks, and their damage is rolled', () => {
		const t = turn(magic);
		const bolt = { do: 'cast' as const, power: 'bolt', on: [t.id('Raider')] };
		expect(() => play(t, { ...bolt, cost: 1, damage: '3d6' })).toThrow('at least 3 Power Points');
		expect(() => play(t, { ...bolt, cost: 9, damage: '9d6' })).toThrow(/no such damage/);
		expect(() => play(t, { ...bolt, cost: 1, on: [t.id('Lurker')] })).toThrow(/nobody like that/);
		expect(() => play(t, { ...bolt, cost: 1, on: [t.id('Ada')] })).toThrow(
			'Aim it at one of them.'
		);
		play(t, { ...bolt, cost: 3, damage: '3d6', cover: -2 }, 7, 2);
		expect(t.state('Ada').powerPoints).toBe(7);
		expect(mine(t).attack).toMatchObject({
			arm: 'Bolt',
			roll: true,
			shots: [{ to: 'a rider', how: 'hit' }]
		});
		play(t, { do: 'damage' }, 1, 2, 3);
		expect(mine(t).attack!.shots[0]).toMatchObject({ damage: 6 });
		expect(mine(t).acts).toEqual({ of: 1, spent: 1, fixed: true });
	});
	it('of a template wait for the GM to say who is under it', () => {
		const t = turn(magic);
		play(t, { do: 'cast', power: 'blast', on: [t.id('Raider')], cost: 3 }, 7, 2);
		expect(mine(t).attack).toMatchObject({ wait: true, roll: false });
	});
	it('on others are resisted as the power says, which waits for the GM', () => {
		const t = turn(magic);
		play(t, { do: 'cast', power: 'stun', on: [t.id('Raider')], cost: 2 }, 5, 2, 2);
		expect(t.check).toMatchObject({ against: [{ trait: 'vigor' }], cast: { save: true } });
		expect(mine(t).roll).toMatchObject({ text: 'to use Stun', opposed: true, settle: false });
		t.roll({ type: 'accept' });
		expect(t.state('Raider').stunned).toBe(true);
	});
	it('leave a condition for their time, with what the player says of it', () => {
		const t = turn(magic);
		play(t, { do: 'cast', power: 'smite', on: [t.id('Ben')], cost: 2, note: 'his rifle' }, 5, 2);
		expect(mine(t).roll).toMatchObject({ settle: true });
		play(t, { do: 'settle' });
		expect(t.state('Ben').conditions).toEqual([{ name: 'Smite: his rifle', turns: 5 }]);
	});
	it('can be tried without the Power Points, and Backlash is left to the GM', () => {
		const t = turn(magic);
		t.change('Ada', { powerPoints: 1 });
		play(t, { do: 'cast', power: 'smite', on: [t.id('Ben')], cost: 2 }, 3, 2);
		expect(t.check.cast).toMatchObject({ short: true });
		expect(mine(t).roll).toMatchObject({ crit: true, again: false, settle: false });
	});
	it('are only their own, and hindered by running', () => {
		const t = turn(magic);
		expect(() => play(t, { do: 'cast', power: 'fly', cost: 3 })).toThrow(/do not have that power/);
		play(t, { do: 'move', how: 'ran' });
		play(t, { do: 'cast', power: 'smite', on: [], cost: 2, place: 1 }, 7, 2);
		expect(mine(t).roll!.plus).toBe(-4);
		const plain = turn();
		expect(mine(plain).caster).toBeUndefined();
		expect(() => play(plain, { do: 'cast', power: 'bolt', cost: 1 })).toThrow(/do not have/);
	});
});

describe('Hold, Defend and Aim, by players', () => {
	it('Hold gives the turn up and takes it when they like, into the next round', () => {
		const t = turn();
		play(t, { do: 'hold' });
		expect(mine(t).hold).toBe(true);
		expect(mine(t).turn).toBeUndefined();
		expect(view(t).turns.find((x) => x.now)!.who[0]!.name).toBe('Ben');
		expect(() => play(t, { do: 'hold' })).toThrow('You are on Hold already.');
		t.do({ type: 'next' });
		play(t, { do: 'go' });
		expect(mine(t)).toMatchObject({ turn: 'now', hold: false, acts: { spent: 0 } });
		play(t, { do: 'support', to: t.id('Ben'), trait: 'shooting', with: 'athletics' }, 2, 2);
		play(t, { do: 'settle' });
		expect(() => play(t, { do: 'hold' })).toThrow(/acted already/);
		play(t, { do: 'end' });
		expect(() => play(t, { do: 'go' })).toThrow('You are not on Hold.');
		expect(view(t).turns.find((x) => x.now)!.who[0]!.name).toBe('a rider');
	});
	it('Hold is not for the Shaken, and is lost by them', () => {
		const t = turn();
		t.change('Ada', { shaken: true });
		expect(() => play(t, { do: 'hold' })).toThrow(/Shaken/);
		t.change('Ada', { shaken: false });
		play(t, { do: 'hold' });
		t.change('Ada', { shaken: true });
		expect(mine(t).hold).toBe(false);
		expect(() => play(t, { do: 'go' })).toThrow('You are not on Hold.');
	});
	it('Hold works alike when the GM has moved on to someone hidden', () => {
		const t = turn();
		t.do({ type: 'go', unit: t.who('Lurker').unit });
		const attack = { type: 'attack' as const, by: [t.id('Lurker')], arm: 'M4|' };
		t.roll({ ...attack, at: [{ id: t.id('Raider') }] }, 5);
		play(t, { do: 'hold' });
		// The Lurker's attack is still on the GM's table, and the player is told of nobody.
		expect(t.fight.matter).not.toBeNull();
		expect(mine(t)).toMatchObject({ hold: true, turn: 'ended' });
		expect(() => play(t, { do: 'go' })).toThrow('Not just yet. Try again in a moment.');
		t.roll({ type: 'close' });
		play(t, { do: 'go' });
		expect(mine(t)).toMatchObject({ hold: false, turn: 'now' });

		// The turn is over for the GM, though the player cannot know it.
		const u = turn({}, {}, 'KH');
		u.do({ type: 'next' });
		expect(mine(u).turn).toBe('now');
		expect(unit(u).done).toBe(true);
		play(u, { do: 'hold' });
		expect(unit(u)).toMatchObject({ hold: true, done: false });
		expect(u.fight.turns).toEqual([unit(u, 'Lurker').id]);
		play(u, { do: 'go' });
		expect(mine(u).turn).toBe('now');
	});
	it('a Hold saved before players had one still clears the table', () => {
		const t = turn();
		t.roll({ type: 'check', who: [t.id('Ada')], as: 'trait', trait: 'notice' }, 3, 2);
		t.do({ type: 'hold', unit: t.who('Ben').unit });
		expect(t.fight.matter).toBeNull();
	});
	it('Defend takes the whole turn, and not from one who ran', () => {
		const t = turn();
		play(t, { do: 'posture', how: 'defend' });
		expect(t.who('Ada').posture).toEqual(['defend']);
		expect(mine(t).acts).toEqual({ of: 1, spent: 1, fixed: true });
		expect(() => play(t, { do: 'act', on: 'other' })).toThrow(/used all your actions/);
		expect(() => play(t, { do: 'move', how: 'ran' })).toThrow(/cannot run/);
		play(t, { do: 'move', how: 'moved' });
		const u = turn();
		play(u, { do: 'move', how: 'ran' });
		expect(() => play(u, { do: 'posture', how: 'defend' })).toThrow(/cannot run/);
		expect(() => play(u, { do: 'posture', how: 'aim' })).toThrow(/stays where they are/);
	});
	it('Aim helps the first thing done in the next turn, and no other', () => {
		const next = (t: Table) => {
			rest(t);
			t.do({
				type: 'deal',
				typed: {
					[t.who('Ada').unit]: 'KS',
					[t.who('Ben').unit]: 'QS',
					[t.who('Raider').unit]: 'JS',
					[t.who('Lurker').unit]: 'TS'
				}
			});
		};
		const t = turn();
		play(t, { do: 'posture', how: 'aim' });
		play(t, { do: 'end' });
		next(t);
		const at = [{ id: t.id('Raider'), range: 'long' }] as const;
		play(t, { do: 'attack', arm: 'M4|', at: [...at] }, 5, 2);
		expect(t.attack.options.aim).toBe(true);
		const u = turn();
		play(u, { do: 'posture', how: 'aim' });
		expect(() => play(u, { do: 'posture', how: 'aim' })).toThrow(/acted already/);
		play(u, { do: 'end' });
		next(u);
		play(u, { do: 'declare', n: 2 });
		play(u, { do: 'act', on: 'other' });
		play(u, { do: 'attack', arm: 'M4|', at: [...at] }, 5, 2);
		expect(u.attack.options.aim).toBe(false);
	});
	it('nothing of it before the first round, or with traits the sheet lacks', () => {
		const t = new Table(joins('Ada', { traits: [trait('brave')] }));
		for (const what of [
			{ do: 'hold' },
			{ do: 'posture', how: 'defend' },
			{ do: 'try', as: 'unshake' }
		] as const)
			expect(() => play(t, what)).toThrow('It is not your turn.');
	});
});
