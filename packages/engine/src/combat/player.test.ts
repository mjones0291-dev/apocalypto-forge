import { describe, expect, it } from 'vitest';
import { cannotReload, playerAsk, PlayerRequest } from './player.ts';
import { magsFor } from './state.ts';
import { extra, joins, m4gun, Table } from './test-table.ts';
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
		expect(cannotReload(t.state('Ada'))).toMatch(/Shaken/);
		expect(() => play(t, { do: 'reload', gun })).toThrow(/Shaken/);
		t.change('Ada', { shaken: false, faults: { M4: 'dropped' } });
		expect(() => play(t, { do: 'reload', gun })).toThrow('M4 is dropped.');
		t.change('Ada', { faults: { M4: null }, dead: true });
		expect(() => play(t, { do: 'reload', gun })).toThrow('You are out of action.');
		expect(uses(t)).toEqual([]);
	});
	it('tells the GM when it was not on its turn', () => {
		const t = table();
		const card = (name: string) => t.fight.combatants.find((c) => c.name === name)!.unit;
		t.do({
			type: 'deal',
			typed: { [card('Ada')]: 'KS', [card('Ben')]: 'QS', [card('Raider')]: 'JS' }
		});
		t.change('Ada', { guns: { [gun]: { loaded: 4 } } });
		play(t, { do: 'reload', gun });
		expect(last(t)).toMatch(/^Ada reloaded the M4: /);
		t.do({ type: 'next' });
		t.change('Ada', { guns: { [gun]: { loaded: 4 } } });
		play(t, { do: 'reload', gun });
		expect(last(t)).toMatch(/^Ada reloaded the M4, not on its turn: /);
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
			{ type: 'change', id: 'x', patch: {} }
		])
			expect(PlayerRequest.safeParse(bad).success).toBe(false);
	});
});
