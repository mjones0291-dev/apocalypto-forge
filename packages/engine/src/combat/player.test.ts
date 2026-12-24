import { describe, expect, it } from 'vitest';
import { cannotAct } from './actions.ts';
import { playerAsk, PlayerRequest } from './player.ts';
import { magsFor, type Gun } from './state.ts';
import { extra, hatchet, joins, m4, m4gun, Table, trait } from './test-table.ts';
import { playerView, replayWatched } from './watch.ts';

const gun = 'M4|M4';
const table = (more: Parameters<typeof joins>[2] = {}) =>
	new Table(
		joins('Ada', {}, { gear: { guns: [{ ...m4gun, mag: true }], wear: [], spare: {} }, ...more }),
		joins('Ben'),
		joins('Raider', {}, extra)
	);
const play = (t: Table, what: PlayerRequest, who = 'Ada', own = 'Ada') =>
	t.do(playerAsk(replayWatched(t.steps), new Set([own]), t.id(who), PlayerRequest.parse(what)));
const last = (t: Table) => t.steps.at(-1)!.text;
const uses = (t: Table) => {
	const w = replayWatched(t.steps);
	const all = ['shaken', 'card', 'power', 'story'] as const;
	return all.filter((on) => {
		try {
			const ask = on === 'story' ? { do: 'benny', on, why: 'x' } : { do: 'benny', on };
			playerAsk(w, new Set(['Ada']), t.id('Ada'), PlayerRequest.parse(ask));
			return true;
		} catch {
			return false;
		}
	});
};

describe('what a player may do', () => {
	it('change magazines, and fill them and the gun from loose rounds', () => {
		const t = table();
		t.change('Ada', {
			guns: { [gun]: { loaded: 4 } },
			mags: { [gun]: [{ loaded: 30 }, { loaded: 12, ammo: 'silver 5.56mm' }] },
			ammo: { '5.56mm': 20, 'silver 5.56mm': 5 }
		});
		const now = () => t.state('Ada');
		const mags = () => magsFor(now(), m4gun).map((m) => m.loaded);
		play(t, { do: 'swap', gun, mag: 0 });
		expect(now().guns[gun]).toEqual({ loaded: 30 });
		expect(mags()).toEqual([4, 12]);
		expect(last(t)).toMatch(/^Ada changed magazines in the M4: /);
		play(t, { do: 'fill', gun, mag: 0 });
		expect(mags()).toEqual([24, 12]);
		expect(now().ammo['5.56mm']).toBe(0);
		expect(() => play(t, { do: 'fill', gun, mag: 0 })).toThrow('You have no loose 5.56mm left.');
		expect(() => play(t, { do: 'reload', gun })).toThrow('It is full.');
		play(t, { do: 'fill', gun, mag: 1 });
		expect(mags()).toEqual([24, 17]);
		play(t, { do: 'swap', gun, mag: 1 });
		expect(now().guns[gun]).toEqual({ loaded: 17, ammo: 'silver 5.56mm' });
		t.change('Ada', { mags: { [gun]: [{ loaded: 17, ammo: 'silver 5.56mm' }, { loaded: 17 }] } });
		expect(() => play(t, { do: 'swap', gun, mag: 0 })).toThrow(/just what is in the gun/);
		play(t, { do: 'swap', gun, mag: 1 });
		expect(() => play(t, { do: 'swap', gun, mag: 2 })).toThrow('There is no such magazine.');
		expect(() => play(t, { do: 'reload', gun: 'x|x' })).toThrow('You have no such gun.');
		expect(() => play(t, { do: 'reload', gun, kind: '9mm' })).toThrow('It does not take those.');
	});
	it('not reload while Shaken or worse, nor a gun that was dropped', () => {
		const t = table();
		t.change('Ada', { guns: { [gun]: { loaded: 4 } }, shaken: true });
		expect(cannotAct(t.state('Ada'))).toMatch(/Shaken/);
		expect(() => play(t, { do: 'reload', gun })).toThrow(/Shaken/);
		t.change('Ada', { shaken: false, faults: { M4: 'dropped' } });
		expect(() => play(t, { do: 'reload', gun })).toThrow('M4 is dropped.');
		t.change('Ada', { faults: { M4: null }, dead: true });
		expect(() => play(t, { do: 'reload', gun })).toThrow('You are out of action.');
		expect(uses(t)).toEqual([]);
	});
	describe('its actions', () => {
		const loose = { guns: { [gun]: { loaded: 4 } }, ammo: { '5.56mm': 20 } };
		/** Ada's turn, with a gun as given. */
		const turn = (g: Partial<Gun> = {}) => {
			const guns = [{ ...m4gun, ...g }];
			const t = table({ gear: { guns, wear: [], spare: {} } });
			const card = (name: string) => t.who(name).unit;
			t.do({
				type: 'deal',
				typed: { [card('Ada')]: 'KS', [card('Ben')]: 'QS', [card('Raider')]: 'JS' }
			});
			t.change('Ada', loose);
			return t;
		};
		const mine = (t: Table) => playerView(replayWatched(t.steps), new Set(['Ada'])).mine[0]!;
		const shoot = (t: Table, options: object = {}, ...dice: number[]) =>
			t.roll(
				{ type: 'attack', by: [t.id('Ada')], arm: 'M4|', at: [{ id: t.id('Raider') }], options },
				...(dice.length ? dice : [2, 2])
			);

		it('are one until more are chosen, and each loose round takes one', () => {
			const t = turn();
			expect(mine(t).acts).toEqual({ of: 1, spent: 0, fixed: false });
			play(t, { do: 'reload', gun });
			expect(t.state('Ada').guns[gun]).toEqual({ loaded: 5 });
			expect(t.state('Ada').ammo['5.56mm']).toBe(19);
			expect(() => play(t, { do: 'reload', gun })).toThrow(/Choose to take more/);
			play(t, { do: 'declare', n: 3 });
			expect(last(t)).toBe('Ada takes 3 actions this turn: 1 of 3 used.');
			play(t, { do: 'act', on: 'other' });
			expect(() => play(t, { do: 'declare', n: 1 })).toThrow('You have used 2 already.');
			play(t, { do: 'act', on: 'draw' });
			expect(() => play(t, { do: 'act', on: 'other' })).toThrow(/Only the GM can allow/);
			t.do({ type: 'actions', id: t.id('Ada'), used: -1 });
			play(t, { do: 'act', on: 'other' });
			expect(mine(t).acts).toEqual({ of: 3, spent: 3, fixed: false });
		});
		it('are not to be changed once a roll was made, but by the GM', () => {
			const t = turn();
			play(t, { do: 'declare', n: 2 });
			shoot(t, { actions: 2 });
			expect(mine(t).acts).toEqual({ of: 2, spent: 1, fixed: true });
			expect(() => play(t, { do: 'declare', n: 3 })).toThrow(/Only the GM can change it/);
			play(t, { do: 'reload', gun });
			expect(() => play(t, { do: 'reload', gun })).toThrow(/Only the GM can allow/);
			t.do({ type: 'actions', id: t.id('Ada'), of: 3 });
			play(t, { do: 'reload', gun });
		});
		it('wait for its own turn, and start again with the next deal', () => {
			const t = turn();
			play(t, { do: 'reload', gun });
			play(t, { do: 'end' });
			for (const what of [
				{ do: 'reload', gun },
				{ do: 'declare', n: 2 },
				{ do: 'act', on: 'other' }
			] as const)
				expect(() => play(t, what)).toThrow('It is not your turn.');
			expect(mine(t).acts).toBeUndefined();
			t.do({ type: 'next' });
			t.do({ type: 'next' });
			t.deal('KS', 'QS', 'JS');
			expect(t.who('Ada').acts).toBeUndefined();
			expect(mine(t).acts).toEqual({ of: 1, spent: 0, fixed: false });
		});
		it('are the same to look at when someone hidden acts after it', () => {
			const t = turn();
			play(t, { do: 'declare', n: 2 });
			play(t, { do: 'reload', gun });
			// No player has seen the Raider.
			t.do({ type: 'go', unit: t.who('Raider').unit });
			expect(mine(t)).toMatchObject({ turn: 'now', acts: { of: 2, spent: 1 } });
			play(t, { do: 'reload', gun });
			expect(mine(t).acts).toMatchObject({ spent: 2 });
			expect(() => play(t, { do: 'reload', gun })).toThrow(/Choose to take more/);
		});
		it('start again for a card paid for after the turn, and not for one before', () => {
			const t = turn();
			const card = () => t.do({ type: 'card', unit: t.who('Ada').unit });
			play(t, { do: 'reload', gun });
			card();
			expect(t.who('Ada').acts).toMatchObject({ spent: 1 });
			play(t, { do: 'end' });
			card();
			expect(t.who('Ada').acts).toBeUndefined();
		});
		it('none for the Shaken', () => {
			const t = turn();
			t.change('Ada', { shaken: true });
			for (const what of [
				{ do: 'declare', n: 2 },
				{ do: 'act', on: 'draw' }
			] as const)
				expect(() => play(t, what)).toThrow(/only free actions/);
		});
		it('load a belt in two, kept from turn to turn', () => {
			const t = turn({ mag: true, load: 2 });
			t.change('Ada', { mags: { [gun]: [{ loaded: 30 }] } });
			play(t, { do: 'swap', gun, mag: 0 });
			expect(last(t)).toBe('Ada is loading the M4, 1 more action to go.');
			expect(t.state('Ada').guns[gun]).toEqual({ loaded: 4 });
			for (let i = 0; i < 3; i++) t.do({ type: 'next' });
			t.deal('KS', 'QS', 'JS');
			expect(Object.values(mine(t).loading)).toMatchObject([{ n: 1 }]);
			play(t, { do: 'swap', gun, mag: 0 });
			expect(t.state('Ada').guns[gun]).toEqual({ loaded: 30 });
			expect(mine(t).loading).toEqual({});
		});
		it('load what it does not know in one more, and not for every round', () => {
			const t = turn({ foreign: true });
			play(t, { do: 'declare', n: 3 });
			play(t, { do: 'reload', gun });
			expect(t.state('Ada').guns[gun]!.loaded).toBe(4);
			play(t, { do: 'reload', gun });
			play(t, { do: 'reload', gun });
			expect(t.state('Ada').guns[gun]!.loaded).toBe(6);
			// Fired, it has to be opened again.
			shoot(t);
			expect(t.who('Ada').loading).toEqual({});
		});
		it('do not load powder and ball into a cylinder, but change it', () => {
			const t = turn({ mag: true, slow: true });
			t.change('Ada', { mags: { [gun]: [{ loaded: 6 }] } });
			expect(() => play(t, { do: 'reload', gun })).toThrow(/takes a minute/);
			expect(mine(t).acts!.spent).toBe(0);
			play(t, { do: 'swap', gun, mag: 0 });
			expect(t.state('Ada').guns[gun]!.loaded).toBe(6);
		});
		it('are only counted for the GM, who may go past them', () => {
			const t = turn();
			t.change('Ada', { guns: { [gun]: { loaded: 30 } } });
			shoot(t);
			t.roll({ type: 'close' });
			shoot(t);
			t.roll({ type: 'close' });
			expect(t.who('Ada').acts).toEqual({ of: 1, spent: 2, rolled: true });
			// Drawing fast is an action in it, with one −2; a free attack is none.
			shoot(t, { draw: true, actions: 1 }, 7, 2);
			expect(t.attack.shots[0]!.total).toBe(5);
			t.roll({ type: 'close' });
			expect(t.who('Ada').acts).toMatchObject({ of: 2, spent: 4 });
			shoot(t, { draw: true, actions: 2 }, 7, 2);
			expect(t.attack.shots[0]!.total).toBe(5);
			t.roll({ type: 'close' });
			shoot(t, { free: 'other' });
			t.roll({ type: 'close' });
			expect(t.who('Ada').acts!.spent).toBe(6);
			// Nor is what others do out of their turn, or what is no action.
			t.roll({ type: 'attack', by: [t.id('Ben')], arm: 'M4|', at: [{ id: t.id('Raider') }] }, 2, 2);
			expect(t.who('Ben').acts).toBeUndefined();
			t.roll({ type: 'close' });
			const check = (more: object = {}) =>
				t.roll({ type: 'check', who: [t.id('Ada')], as: 'trait', trait: 'notice', ...more }, 3, 2);
			check();
			expect(t.who('Ada').acts!.spent).toBe(6);
			check({ act: true });
			expect(t.who('Ada').acts!.spent).toBe(7);
			t.do({ type: 'change', id: t.id('Ada'), patch: { wounds: 1 }, cost: 2 });
			expect(t.who('Ada').acts!.spent).toBe(9);
			expect(() => t.do({ type: 'actions', id: t.id('Ben'), used: 1 })).toThrow(/not Ben's turn/);
		});
	});
	describe('its attacks', () => {
		const arm = 'M4|';
		/** Ada's turn; the Raider is shown as "a rider", and the Lurker is not. */
		const turn = (fighter: Parameters<typeof joins>[1] = {}, foe = {}) => {
			const t = new Table(
				joins('Ada', fighter, {
					gear: { guns: [{ ...m4gun, mag: true }], wear: [], spare: {} }
				}),
				joins('Raider', foe, extra),
				joins('Lurker', {}, extra)
			);
			const card = (name: string) => t.who(name).unit;
			t.do({
				type: 'deal',
				typed: { [card('Ada')]: 'KS', [card('Raider')]: 'QS', [card('Lurker')]: 'JS' }
			});
			t.do({ type: 'show', who: [{ ids: [t.id('Raider')], name: 'a rider' }] });
			return t;
		};
		const mine = (t: Table) => playerView(replayWatched(t.steps), new Set(['Ada'])).mine[0]!;
		const rolls = (t: Table, what: PlayerRequest, ...dice: number[]) => {
			t.dice = dice;
			return play(t, what);
		};
		type Shoot = Extract<PlayerRequest, { do: 'attack' }>;
		const at = (t: Table, more: object = {}, options: Shoot['options'] = {}, key = arm): Shoot => ({
			do: 'attack',
			arm: key,
			at: [{ id: t.id('Raider'), ...more }],
			options
		});

		it('are rolled, and their damage, and each can be bought again', () => {
			const t = turn();
			rolls(t, at(t, { range: 'medium', cover: -2 }), 6, 2);
			expect(t.attack.shots[0]).toMatchObject({ tn: 4, total: 2, raises: -1 });
			expect(mine(t).attack).toMatchObject({
				arm: 'M4',
				again: true,
				roll: false,
				shots: [{ to: 'a rider', how: 'cover', total: 2 }]
			});
			expect(() => play(t, { do: 'damage' })).toThrow('You have no hit to roll damage for.');
			rolls(t, { do: 'reroll' }, 8, 7, 1);
			expect(t.state('Ada').bennies).toBe(2);
			expect(mine(t).attack).toMatchObject({ tries: 2, shots: [{ how: 'raise', total: 11 }] });
			expect(() => play(t, { do: 'end' })).toThrow('Roll your damage first.');
			rolls(t, { do: 'damage' }, 2, 1, 1);
			expect(mine(t).attack).toMatchObject({
				again: false,
				roll: false,
				shots: [{ damage: 4, again: true, done: false }]
			});
			expect(() => play(t, { do: 'reroll' })).toThrow('It is too late to roll that again.');
			expect(() => play(t, { do: 'damage' })).toThrow(/no hit/);
			rolls(t, { do: 'redamage', hit: 0 }, 5, 6, 2);
			expect(mine(t).attack!.shots[0]).toMatchObject({ damage: 13 });
			expect(t.state('Ada').bennies).toBe(1);
			// Taking it is for the GM, and then there is nothing more to do about it.
			t.roll({ type: 'take', shots: [0] });
			expect(mine(t).attack).toBeUndefined();
			expect(() => play(t, { do: 'redamage', hit: 0 })).toThrow(/no such damage/);
			play(t, { do: 'end' });
		});
		it('tell nothing of what the GM keeps', () => {
			const t = turn({}, { parry: 9, toughness: 11 });
			rolls(t, at(t, {}, {}, 'Hatchet|'), 7, 2);
			const sent = JSON.stringify(mine(t).attack);
			expect(sent).toContain('"miss"');
			expect(sent).not.toMatch(/Raider|"tn"|9/);
			for (const id of [t.id('Lurker'), t.id('Ada'), 'nobody'])
				expect(() => play(t, { ...at(t), at: [{ id }] })).toThrow(
					'There is nobody like that to attack.'
				);
		});
		it('take one of the actions chosen, with its penalty, and no more than those', () => {
			const t = turn();
			play(t, { do: 'declare', n: 2 });
			rolls(t, at(t), 3, 3);
			expect(t.attack.shots[0]!.total).toBe(1);
			expect(mine(t).acts).toEqual({ of: 2, spent: 1, fixed: true });
			rolls(t, at(t), 2, 2);
			expect(() => play(t, at(t))).toThrow(/Only the GM can allow another/);
		});
		it('are counted while someone hidden is really acting', () => {
			const t = turn();
			t.do({ type: 'go', unit: t.who('Lurker').unit });
			expect(mine(t).turn).toBe('now');
			rolls(t, at(t), 2, 2);
			expect(mine(t).acts).toMatchObject({ spent: 1 });
			expect(() => play(t, at(t))).toThrow(/used all your actions/);
		});
		it('wait for their turn, for what is on the table, and for whoever is Shaken', () => {
			const t = turn();
			t.change('Ada', { shaken: true });
			expect(() => play(t, at(t))).toThrow(/only free actions/);
			t.change('Ada', { shaken: false });
			t.roll({ type: 'attack', by: [t.id('Lurker')], arm, at: [{ id: t.id('Raider') }] }, 5);
			expect(() => play(t, at(t))).toThrow('Not just yet. Try again in a moment.');
			expect(mine(t).attack).toBeUndefined();
			t.roll({ type: 'close' });
			play(t, { do: 'end' });
			expect(() => play(t, at(t))).toThrow('It is not your turn.');
		});
		it('spread their dice, all of them, and fire no more than is loaded', () => {
			const t = turn();
			expect(() => play(t, at(t, {}, { rof: 3 }))).toThrow('Share out all 3 dice');
			expect(() => play(t, at(t, {}, { rof: 4, burst: true }))).toThrow(/Rate of Fire of 3/);
			t.change('Ada', { guns: { [gun]: { loaded: 4 } } });
			expect(() => play(t, at(t, { dice: 3 }, { rof: 3 }))).toThrow(/this takes 10/);
			t.change('Ada', { guns: { [gun]: { loaded: 30 } } });
			t.do({ type: 'show', who: [{ ids: [t.id('Lurker')], name: 'another' }] });
			const both = [{ id: t.id('Raider'), dice: 2 }, { id: t.id('Lurker') }];
			rolls(t, { ...at(t), at: both, options: { rof: 3 } }, 7, 7, 1, 1);
			expect(mine(t).attack!.shots.map((s) => [s.to, s.how])).toEqual([
				['a rider', 'hit'],
				['a rider', 'hit'],
				['another', 'miss']
			]);
			expect(t.state('Ada').guns[gun]).toEqual({ loaded: 20 });
			rolls(t, { do: 'damage' }, 1, 2, 3, 4);
			expect(mine(t).attack!.shots.map((s) => s.damage)).toEqual([3, 7, undefined]);
		});
		it('need the Edge, and no more often than it allows', () => {
			const plain = turn();
			const swing = (t: Table, options: Shoot['options']) => at(t, {}, options, 'Hatchet|');
			expect(() => play(plain, swing(plain, { sweep: true }))).toThrow('You do not have Sweep.');
			expect(() => play(plain, at(plain, {}, { doubleTap: true }))).toThrow(
				'You do not have Double Tap.'
			);
			const t = turn({ traits: [trait('first-strike')], arms: [m4, hatchet] });
			play(t, { do: 'end' });
			expect(() => play(t, at(t, {}, { free: 'first-strike' }))).toThrow(/hand weapon/);
			rolls(t, swing(t, { free: 'first-strike' }), 2, 2);
			expect(mine(t).edges).toEqual({});
			// It is missed out of turn, and may be bought again all the same.
			expect(mine(t).attack).toMatchObject({ again: true });
			expect(() => play(t, swing(t, { free: 'first-strike' }))).toThrow(/already/);
			expect(() => play(t, swing(t, { free: 'counterattack' }))).toThrow(/do not have/);
			expect(t.who('Ada').acts).toBeUndefined();
		});
		it('leave a template to the GM, and tell nothing of anyone hidden under it', () => {
			const grenade = {
				...m4,
				key: 'G|',
				name: 'Grenade',
				damage: '3d6 MBT',
				rof: 1,
				gun: undefined
			};
			const t = turn({ arms: [grenade] });
			rolls(t, at(t, {}, {}, 'G|'), 5, 2);
			expect(mine(t).attack).toMatchObject({ wait: true, roll: false, again: true });
			t.roll({ type: 'catch', who: [t.id('Raider'), t.id('Lurker')] });
			expect(mine(t).attack).toMatchObject({ wait: false, roll: true, shots: [{ to: 'a rider' }] });
			rolls(t, { do: 'damage' }, 1, 2, 3);
			expect(t.attack.shots.map((s) => Boolean(s.damage))).toEqual([true, false]);
		});
		it('are hindered by running, as reloading is', () => {
			const t = turn();
			play(t, { do: 'declare', n: 3 });
			play(t, { do: 'move', how: 'ran' });
			expect(last(t)).toBe('Ada ran this turn: 0 of 3 used.');
			play(t, { do: 'move', how: 'no' });
			play(t, { do: 'move', how: 'ran' });
			rolls(t, at(t), 7, 2);
			// Three actions, and running.
			expect(t.attack.shots[0]!.total).toBe(1);
			expect(() => play(t, { do: 'move', how: 'moved' })).toThrow(/Only the GM/);
			t.change('Ada', { ammo: { '5.56mm': 20 } });
			const was = t.state('Ada').guns[gun]!.loaded;
			rolls(t, { do: 'reload', gun }, 8, 1, 1);
			expect(mine(t)).toMatchObject({
				acts: { spent: 2, move: 'ran' },
				roll: { trait: 'Agility', plus: -6, raises: -1, again: true, settle: true }
			});
			play(t, { do: 'settle' });
			expect(t.state('Ada').guns[gun]!.loaded).toBe(was);
			rolls(t, { do: 'reload', gun }, 8, 3, 1);
			play(t, { do: 'settle' });
			expect(last(t)).toBe('Ada loaded a round into the M4.');
			expect(t.state('Ada').guns[gun]!.loaded).toBe(was + 1);
			expect(mine(t).acts!.spent).toBe(3);
		});
		it('are not there to be made in a fight from before sheets were kept in it', () => {
			const t = turn();
			const steps = JSON.parse(JSON.stringify(t.steps)) as typeof t.steps;
			for (const s of steps) if (s.type === 'join') delete (s as { fighters?: unknown }).fighters;
			const w = replayWatched(steps);
			expect(playerView(w, new Set(['Ada'])).mine[0]).toMatchObject({ arms: [], edges: {} });
		});
	});
	it('spend its own Bennies, on what they can be spent on', () => {
		const t = table({ powerPoints: 10 });
		expect(uses(t)).toEqual(['story']);
		t.change('Ada', { shaken: true, powerPoints: 7 });
		expect(uses(t)).toEqual(['shaken', 'power', 'story']);
		play(t, { do: 'benny', on: 'shaken' });
		play(t, { do: 'benny', on: 'power' });
		expect(t.state('Ada')).toMatchObject({ shaken: false, powerPoints: 10, bennies: 1 });
		play(t, { do: 'benny', on: 'story', why: 'a root cellar' });
		expect(last(t)).toBe('Ada spent a Benny (“a root cellar”): Bennies 1 to 0.');
		expect(uses(t)).toEqual([]);
		expect(() => play(t, { do: 'benny', on: 'story', why: 'x' })).toThrow(
			'You have no Bennies left.'
		);
	});
	it('Soak a hit of its own, and only while there are Wounds left in it', () => {
		const t = table();
		t.do({ type: 'share', on: true });
		const hits = () => {
			const w = replayWatched(t.steps);
			return playerView(w, new Set(['Ada'])).mine[0]!.hits;
		};
		// The one at Ben comes first: that there is one is not told by the count.
		t.roll(
			{
				type: 'attack',
				by: [t.id('Raider')],
				arm: 'M4|',
				at: [
					{ id: t.id('Ben'), tn: 1 },
					{ id: t.id('Ada'), tn: 1 },
					{ id: t.id('Ada'), tn: 1 }
				],
				options: { rof: 3 }
			},
			...[4, 4, 4]
		);
		expect(hits()).toEqual([]);
		t.roll({ type: 'damage', shots: [0, 1, 2] }, ...[1, 1, 7, 6, 1, 1]);
		expect(hits()).toEqual([{ damage: 13, wounds: 2, soaked: 0, open: true }]);
		const soak = (...dice: number[]) => {
			t.dice = dice;
			return play(t, { do: 'soak', hit: 0 });
		};
		soak(4, 2);
		expect(hits()).toEqual([{ damage: 13, wounds: 2, soaked: 1, open: true }]);
		soak(3, 1);
		expect(t.state('Ada').bennies).toBe(1);
		expect(hits()[0]).toMatchObject({ soaked: 1 });
		// The hit that did nothing is taken first, as in the playtest: the Soak stays, and can be taken.
		t.roll({ type: 'take', shots: [2] });
		expect(t.attack.shots[1]).toMatchObject({ soak: { removed: 1 } });
		expect(() => play(t, { do: 'soak', hit: 1 })).toThrow('There is no such hit to Soak.');
		t.roll({ type: 'take', shots: [1] }, 1, 2);
		expect(t.state('Ada').wounds).toBe(1);
		expect(hits()).toEqual([]);
	});
	describe('the rolls that are forced on it', () => {
		const mine = (t: Table) => playerView(replayWatched(t.steps), new Set(['Ada'])).mine[0]!;
		const playing = (t: Table, what: PlayerRequest, ...dice: number[]) => {
			t.dice = dice;
			return play(t, what);
		};
		/** Ada fires, fails critically, and the table says this. */
		const failed = (n: number, arm = 'M4|') => {
			const t = table();
			t.do({ type: 'share', on: true });
			t.roll({ type: 'attack', by: [t.id('Ada')], arm, at: [{ id: t.id('Raider') }] }, 1, 1);
			t.roll({ type: 'mishap', by: t.id('Ada'), typed: { table: n } });
			return t;
		};

		it('keeps hold of its weapon after a Critical Failure, with a Benny if need be', () => {
			const t = failed(11);
			expect(t.state('Ada')).toMatchObject({ distracted: false, faults: {} });
			expect(mine(t).owed).toEqual([
				{ text: 'Agility, to keep hold of M4', trait: 'Agility', plus: -2, tn: 4 }
			]);
			expect(() => play(t, { do: 'settle' })).toThrow('You have no roll to decide on.');
			expect(() => play(t, { do: 'roll', owed: 1 })).toThrow('You have no such roll to make.');
			playing(t, { do: 'roll', owed: 0 }, 5, 2);
			expect(mine(t).roll).toMatchObject({ total: 3, raises: -1, again: true, settle: true });
			expect(() => play(t, { do: 'roll', owed: 0 })).toThrow('Settle your roll first.');
			// The worse of the two is not kept, and a better one is.
			playing(t, { do: 'reroll' }, 3, 2);
			expect(mine(t).roll).toMatchObject({ total: 3, tries: 2 });
			playing(t, { do: 'reroll' }, 7, 2);
			expect(mine(t).roll).toMatchObject({ total: 5, raises: 0 });
			expect(t.state('Ada').bennies).toBe(1);
			play(t, { do: 'settle' });
			expect(t.state('Ada')).toMatchObject({ distracted: true, faults: {} });
			expect(mine(t)).toMatchObject({ owed: [] });
			expect(mine(t).roll).toBeUndefined();
		});
		it('drops it, whichever way it was being used', () => {
			const t = failed(11, 'Rifle butt|');
			playing(t, { do: 'roll', owed: 0 }, 4, 2);
			play(t, { do: 'settle' });
			expect(t.state('Ada')).toMatchObject({ distracted: false, faults: { M4: 'dropped' } });
			expect(t.who('Ada').owes).toEqual([]);
		});
		it('stays standing or falls, and cannot buy back a Critical Failure', () => {
			const t = failed(12);
			playing(t, { do: 'roll', owed: 0 }, 5, 6, 2);
			play(t, { do: 'settle' });
			expect(t.state('Ada')).toMatchObject({ vulnerable: true, prone: false });
			const u = failed(12);
			playing(u, { do: 'roll', owed: 0 }, 1, 1);
			expect(mine(u).roll).toMatchObject({ crit: true, again: false });
			expect(() => play(u, { do: 'reroll' })).toThrow(/Critical Failure/);
			play(u, { do: 'settle' });
			expect(u.state('Ada')).toMatchObject({ vulnerable: false, prone: true });
		});
		it('waits for what else is on the table, and does not touch it', () => {
			const t = failed(12);
			t.roll({ type: 'check', who: [t.id('Raider')], as: 'stun' }, 3);
			expect(mine(t).roll).toBeUndefined();
			for (const what of [{ do: 'reroll' }, { do: 'settle' }] as const)
				expect(() => play(t, what)).toThrow('You have no roll to decide on.');
			expect(() => play(t, { do: 'roll', owed: 0 })).toThrow(/^Not just yet/);
		});
		it("does not sweep away a Critical Failure of somebody else's that is still to be rolled", () => {
			const t = failed(12);
			t.roll(
				{ type: 'attack', by: [t.id('Ben')], arm: 'M4|', at: [{ id: t.id('Raider') }] },
				...[1, 1]
			);
			expect(t.attack.mishaps).toEqual([t.id('Ben')]);
			expect(() => play(t, { do: 'roll', owed: 0 })).toThrow(/^Not just yet/);
			t.roll({ type: 'mishap', by: t.id('Ben'), typed: { table: 9 } });
			playing(t, { do: 'roll', owed: 0 }, 5, 2);
			expect(mine(t).roll).toMatchObject({ total: 3 });
		});
		it('has no roll to make for what was broken or dropped some other way', () => {
			const t = failed(11);
			const at = [{ id: t.id('Ada'), called: 'weapon' as const, item: 'M4', tn: 1 }];
			t.roll({ type: 'attack', by: [t.id('Raider')], arm: 'M4|', at }, 7);
			t.roll({ type: 'damage', shots: [0] }, 7, 6);
			t.roll({ type: 'take', shots: [0] });
			expect(t.state('Ada').faults).toEqual({ M4: 'broken' });
			expect(mine(t).owed).toEqual([]);
		});
		it('is not shown a plain Trait roll, which may be secret, and leaves Fear to the GM', () => {
			const t = table();
			t.do({ type: 'share', on: true });
			t.roll({ type: 'check', who: [t.id('Ada')], as: 'trait', trait: 'notice' }, 3, 2);
			expect(mine(t).roll).toBeUndefined();
			expect(() => play(t, { do: 'reroll' })).toThrow('You have no roll to decide on.');
			t.roll({ type: 'close' });
			t.roll({ type: 'check', who: [t.id('Ada')], as: 'fear' }, 3, 2);
			expect(mine(t).roll).toMatchObject({ again: true, settle: false });
			expect(() => play(t, { do: 'settle' })).toThrow('The GM takes it from here.');
		});
		it('says what was in the hand that was hit', () => {
			const t = table();
			t.do({ type: 'share', on: true });
			const at = [{ id: t.id('Ada'), called: 'hand' as const, tn: 1 }];
			t.roll({ type: 'attack', by: [t.id('Raider')], arm: 'M4|', at }, 7);
			t.roll({ type: 'damage', shots: [0] }, 3, 3);
			t.roll({ type: 'take', shots: [0] });
			const [owed] = mine(t).owed;
			expect(owed!.things).toContainEqual({ key: 'M4', name: 'M4' });
			expect(() => play(t, { do: 'roll', owed: 0 })).toThrow('Say what was in your hand.');
			playing(t, { do: 'roll', owed: 0, thing: 'M4' }, 5, 2);
			play(t, { do: 'settle' });
			expect(t.state('Ada').faults).toEqual({ M4: 'dropped' });
		});
	});
	it('buy a card before anyone acts, as far as it can see', () => {
		const t = table();
		const card = (name: string) => t.fight.combatants.find((c) => c.name === name)!.unit;
		t.do({
			type: 'deal',
			typed: { [card('Ada')]: '2S', [card('Ben')]: 'QS', [card('Raider')]: 'JS' }
		});
		expect(uses(t)).toEqual(['card', 'story']);
		play(t, { do: 'benny', on: 'card' });
		expect(t.state('Ada').bennies).toBe(2);
		t.do({ type: 'next' });
		expect(uses(t)).toEqual(['story']);
		expect(() => play(t, { do: 'benny', on: 'card' })).toThrow(/before anyone acts/);
	});
	it('nothing with anybody else, and all of them refused alike', () => {
		const t = table();
		const what = { do: 'benny', on: 'story', why: 'x' } as const;
		const refusal = 'That is not a character of yours in this fight.';
		expect(() => play(t, what, 'Ben')).toThrow(refusal);
		expect(() => play(t, what, 'Raider', 'Raider')).toThrow(refusal);
		expect(() => playerAsk(replayWatched(t.steps), new Set(['Ada']), 'nobody', what)).toThrow(
			refusal
		);
	});
	it('nothing that is not on the list', () => {
		for (const bad of [
			{ do: 'benny', on: 'pool' },
			{ do: 'benny', on: 'card', typed: 'RJ' },
			{ do: 'benny', on: 'shaken', paidBy: 'free' },
			{ do: 'reload', gun, patch: { bennies: 9 } },
			{ do: 'swap', gun, mag: -1 },
			{ do: 'declare', n: 4 },
			{ type: 'change', id: 'x', patch: {} }
		])
			expect(PlayerRequest.safeParse(bad).success).toBe(false);
	});
});
