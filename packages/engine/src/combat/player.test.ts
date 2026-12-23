import { describe, expect, it } from 'vitest';
import { cannotReload, playerAsk, PlayerRequest } from './player.ts';
import { magsFor } from './state.ts';
import { extra, joins, m4gun, Table } from './test-table.ts';
import { replayWatched } from './watch.ts';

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
