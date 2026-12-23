import { describe, expect, it } from 'vitest';
import { evaluate } from '../evaluate.ts';
import { Chance } from '../random.ts';
import { testData, testVeterans } from '../test-data.ts';
import { cardValue, DECK, Draw, drawCard, isJoker, rankOf, readCard, type Card } from './cards.ts';
import { apply, plan, replay, type Ask, type Chances, type Joiner, type Step } from './fight.ts';
import { currentUnit, emptyFight, FightError, roundOver, type Fight } from './table.ts';
import {
	changeState,
	describeChange,
	fire,
	fitState,
	FLAGS,
	addMag,
	countOf,
	dropMag,
	fillMag,
	freshState,
	gearAsIs,
	loadedIn,
	magsFor,
	moveGun,
	PlayState,
	playProfile,
	setMag,
	standing,
	swapMag,
	reload,
	startOfTurn,
	StatePatch,
	strayGear,
	traitPenalty,
	type Gun,
	type PlayProfile
} from './state.ts';

const { rules, profiles } = testData();
const veterans = testVeterans();
const profileOf = (doc: (typeof veterans)[number]): PlayProfile =>
	playProfile(doc, evaluate(doc, rules), rules);
const veteran = (name: string) => profileOf(veterans.find((v) => v.name.includes(name))!);
const creature = (id: string) => profileOf(profiles.find((p) => p.id === id)!.doc);

const plain: PlayProfile = {
	name: 'Ada',
	kind: 'pc',
	wildCard: true,
	pace: '6',
	parry: '5',
	toughness: '5',
	maxWounds: 3,
	bennies: 3,
	powerPoints: 0,
	extraCards: 0,
	quick: false,
	hesitant: false,
	tactician: 0,
	nerves: 0,
	gear: {
		guns: [{ key: 'M4|M4', name: 'M4', capacity: 30, ammo: '5.56mm' }],
		wear: [{ key: 'M4', name: 'M4', start: 2 }],
		spare: { '5.56mm': 50 }
	}
};
const person = (name: string, more: Partial<PlayProfile> = {}): PlayProfile => ({
	...plain,
	name,
	...more
});
const joiner = (profile: PlayProfile, more: Partial<Joiner> = {}): Joiner => ({
	characterId: profile.name,
	version: 1,
	profile,
	side: profile.kind === 'pc' ? 'heroes' : 'foes',
	count: 1,
	keep: profile.kind === 'pc',
	...more
});
const regular = person('Regular', { kind: 'npc', wildCard: false, maxWounds: 0, bennies: 0 });
const sergeant = person('Sergeant', { kind: 'npc', bennies: 2 });

/** A deck with these cards on top. */
const stacked = (...top: Card[]) => [...top, ...DECK.filter((c) => !top.includes(c))];

class Table {
	steps: Step[] = [];
	private n = 0;
	deck: Card[] = stacked();
	get fight(): Fight {
		return replay(this.steps);
	}
	do(ask: Ask): Fight {
		const chance: Chances = {
			deck: () => this.deck,
			id: () => `id${++this.n}`,
			die: () => 1
		};
		this.steps.push(plan(this.fight, ask, chance));
		return this.fight;
	}
	deal(...top: Card[]): Fight {
		this.deck = stacked(...top);
		return this.do({ type: 'deal' });
	}
	id(name: string) {
		return this.fight.combatants.find((c) => c.name === name)!.id;
	}
	unit(name: string) {
		return this.fight.units.find((u) => u.name === name)!;
	}
	get now() {
		return currentUnit(this.fight)?.name;
	}
	state(name: string) {
		return this.fight.combatants.find((c) => c.name === name)!.state;
	}
	change(name: string, patch: StatePatch) {
		return this.do({ type: 'change', id: this.id(name), patch });
	}
}
function table(...who: Joiner[]) {
	const t = new Table();
	t.do({ type: 'join', who });
	return t;
}

describe('Action Cards (SWADE pp. 91–92)', () => {
	it('is a deck of 54, counted down by rank and then Spades, Hearts, Diamonds, Clubs', () => {
		expect(new Set(DECK).size).toBe(54);
		expect(
			['2S', '10C', 'AC', 'BJ', '10D', 'AS', 'RJ', '10H', 'KS'].sort(
				(a, b) => cardValue(b) - cardValue(a)
			)
		).toEqual(['RJ', 'BJ', 'AS', 'AC', 'KS', '10H', '10D', '10C', '2S']);
	});

	it('reads a card as it is typed', () => {
		const read: Record<string, Card | undefined> = {
			as: 'AS',
			'10 of Hearts': '10H',
			'Q♦': 'QD',
			'two clubs': '2C',
			joker: 'RJ',
			'black joker': 'BJ',
			'11s': undefined,
			'': undefined
		};
		for (const [text, card] of Object.entries(read)) expect(readCard(text), text).toBe(card);
		for (const c of DECK) expect(readCard(c)).toBe(c);
	});

	const none = { extraCards: 0, quick: false, hesitant: false };
	const from = (...top: Card[]) => new Draw(stacked(...top), []);
	it('gives Level Headed the best of two or three (p. 43)', () => {
		expect(drawCard(from('4S', 'KD'), { ...none, extraCards: 1 }).card).toBe('KD');
		expect(drawCard(from('4S', 'KD', 'AC'), { ...none, extraCards: 2 }).card).toBe('AC');
	});
	it('lets Quick replace a Five or lower until it is higher (p. 40)', () => {
		expect(drawCard(from('5S', '2D', '6C'), { ...none, quick: true })).toEqual({
			card: '6C',
			drawn: ['5S', '2D', '6C']
		});
		// With Level Headed, the better card is chosen first.
		expect(drawCard(from('5S', '3D', '9C'), { ...none, quick: true, extraCards: 1 }).card).toBe(
			'9C'
		);
		expect(drawCard(from('5S', '8D', '9C'), { ...none, quick: true, extraCards: 1 }).card).toBe(
			'8D'
		);
	});
	it('gives Hesitant the lower of two, but a Joker is a Joker (p. 25)', () => {
		expect(drawCard(from('4S', 'KD'), { ...none, hesitant: true }).card).toBe('4S');
		expect(drawCard(from('4S', 'BJ'), { ...none, hesitant: true }).card).toBe('BJ');
	});
	it('shuffles back the discards when the deck runs out, never a card in play', () => {
		const draw = new Draw(stacked(), DECK.slice(0, 53), ['AS']);
		const last = draw.next();
		expect(last).toBe(DECK[53]);
		const more = Array.from({ length: 52 }, () => draw.next());
		expect(new Set([...more, last, 'AS']).size).toBe(54);
		expect(() => draw.next()).toThrow(/more turns/);
	});
});

describe('a round', () => {
	it('deals one card to each Wild Card and one to a group of Extras (p. 92)', () => {
		const t = table(joiner(plain), joiner(sergeant), joiner(regular, { count: 8 }));
		const f = t.deal('5S', 'KD', '9C');
		expect(f.units.map((u) => [u.name, u.card])).toEqual([
			['Ada', '5S'],
			['Sergeant', 'KD'],
			['Regular', '9C']
		]);
		expect(f.combatants).toHaveLength(10);
		expect(f.combatants.at(-1)!.name).toBe('Regular 8');
		expect(t.now).toBe('Sergeant');
		t.do({ type: 'next' });
		expect(t.now).toBe('Regular');
		t.do({ type: 'next' });
		expect(t.now).toBe('Ada');
		expect(roundOver(t.do({ type: 'next' }))).toBe(true);
		expect(() => t.do({ type: 'next' })).toThrow(FightError);
	});

	it('does not deal until everyone has acted', () => {
		const t = table(joiner(plain), joiner(sergeant));
		t.deal();
		expect(() => t.deal()).toThrow(/still to act/);
	});

	it("gives every player character a Benny for a player's Joker, and shuffles after (pp. 89, 92)", () => {
		const t = table(joiner(plain), joiner(person('Cody')), joiner(sergeant));
		t.deal('RJ', '3D', '4C');
		expect(t.now).toBe('Ada');
		expect([t.state('Ada'), t.state('Cody'), t.state('Sergeant')].map((s) => s.bennies)).toEqual([
			4, 4, 2
		]);
		expect(t.fight.shuffle).toBe(true);
		for (let i = 0; i < 3; i++) t.do({ type: 'next' });
		t.deck = stacked('3D');
		const f = t.do({ type: 'deal' });
		expect(f.units[0]!.card).toBe('3D');
		expect(f.used).toHaveLength(3);
	});

	it("puts a Benny in the GM's pool and one with each enemy Wild Card for the villains' (p. 89)", () => {
		const t = table(joiner(plain), joiner(sergeant), joiner(regular, { count: 3 }));
		t.do({ type: 'pool', n: 1 });
		const f = t.deal('5S', '6S', 'BJ');
		expect(f.pool).toBe(2);
		expect(t.state('Sergeant').bennies).toBe(3);
		expect(t.state('Regular 1').bennies).toBe(0);
		expect(t.state('Ada').bennies).toBe(3);
	});

	it('gives two Bennies each when the players are dealt both Jokers', () => {
		const t = table(joiner(plain), joiner(person('Cody')));
		t.deal('RJ', 'BJ');
		expect(t.state('Cody').bennies).toBe(5);
	});

	it('takes cards dealt by hand, and deals the rest from what is left', () => {
		const t = table(joiner(plain), joiner(sergeant));
		t.deck = stacked('KD');
		const f = t.do({ type: 'deal', typed: { [t.unit('Ada').id]: 'KD' } });
		expect(f.units[0]!.card).toBe('KD');
		expect(f.units[1]!.card).not.toBe('KD');
		const t2 = table(joiner(plain), joiner(sergeant));
		const [a, b] = t2.fight.units;
		expect(() => t2.do({ type: 'deal', typed: { [a!.id]: 'KD', [b!.id]: 'KD' } })).toThrow(
			/same card/
		);
	});

	it('sells a better card for a Benny, and keeps the best (p. 90)', () => {
		const t = table(joiner(plain), joiner(sergeant));
		t.deal('9S', 'QD');
		t.deck = stacked('4H');
		t.do({ type: 'card', unit: t.unit('Ada').id, paidBy: t.id('Ada') });
		expect(t.unit('Ada').card).toBe('9S');
		t.deck = stacked('AH');
		t.do({ type: 'card', unit: t.unit('Ada').id, paidBy: t.id('Ada') });
		expect(t.unit('Ada').card).toBe('AH');
		expect(t.state('Ada').bennies).toBe(1);
		expect(t.now).toBe('Ada');
		expect(() => t.do({ type: 'card', unit: t.unit('Sergeant').id, paidBy: 'pool' })).toThrow(
			/no Bennies/
		);
	});

	it('holds, keeps the Hold into the next round, and interrupts (p. 102)', () => {
		const t = table(joiner(plain), joiner(sergeant), joiner(regular, { count: 2 }));
		t.deal('KS', 'QS', 'JS');
		t.do({ type: 'hold', unit: t.unit('Ada').id });
		expect(t.now).toBe('Sergeant');
		t.do({ type: 'next' });
		t.do({ type: 'next' });
		expect(roundOver(t.fight)).toBe(true);
		const f = t.deal('AS', '2C');
		expect(f.units.map((u) => u.card)).toEqual([null, 'AS', '2C']);
		expect(t.now).toBe('Sergeant');
		t.do({ type: 'go', unit: t.unit('Ada').id });
		expect(t.now).toBe('Ada');
		t.do({ type: 'next' });
		// The one interrupted finishes.
		expect(t.now).toBe('Sergeant');
		t.do({ type: 'next' });
		expect(t.now).toBe('Regular');
	});

	it('loses the Hold and the turn when Shaken or Stunned (p. 102)', () => {
		const t = table(joiner(plain), joiner(sergeant));
		t.deal('KS', 'QS');
		t.do({ type: 'hold', unit: t.unit('Ada').id });
		t.change('Ada', { shaken: true });
		expect(t.unit('Ada')).toMatchObject({ hold: false, done: true });
		expect(() => t.do({ type: 'go', unit: t.unit('Ada').id })).toThrow(/already acted/);
		expect(() => {
			t.do({ type: 'next' });
			t.deal('KS', 'QS');
			t.do({ type: 'hold', unit: t.unit('Ada').id });
		}).toThrow(/Shaken/);
	});

	it('keeps Distracted and Vulnerable to the end of the next turn (p. 100)', () => {
		const t = table(joiner(plain), joiner(sergeant));
		t.deal('KS', 'QS');
		// Before the sergeant's turn: gone when it ends. On Ada's own: through her next.
		t.change('Sergeant', { distracted: true });
		t.change('Ada', { vulnerable: true });
		t.do({ type: 'next' });
		expect(t.state('Ada').vulnerable).toBe(true);
		t.do({ type: 'next' });
		expect(t.state('Sergeant').distracted).toBe(false);
		expect(t.steps.at(-1)!.text).toBe('Sergeant finished. Sergeant: no longer Distracted.');
		t.deal('KS', 'QS');
		t.do({ type: 'next' });
		expect(t.state('Ada').vulnerable).toBe(false);
	});

	it('counts down what lasts a number of turns', () => {
		const t = table(joiner(plain));
		t.change('Ada', { conditions: [{ name: 'boost Fighting', turns: 2 }, { name: 'deafened' }] });
		t.deal();
		t.do({ type: 'next' });
		expect(t.state('Ada').conditions).toEqual([
			{ name: 'boost Fighting', turns: 1 },
			{ name: 'deafened' }
		]);
		t.deal();
		t.do({ type: 'next' });
		expect(t.state('Ada').conditions).toEqual([{ name: 'deafened' }]);
	});

	it('passes over Extras who are down, and still deals to a Wild Card who is (p. 95)', () => {
		const quick = person('Quinn', { quick: true, extraCards: 1 });
		const t = table(joiner(quick), joiner(regular));
		t.deal('KS', 'KD', 'QS');
		t.change('Quinn', { wounds: 4 });
		expect(t.state('Quinn')).toMatchObject({ wounds: 3, incapacitated: true });
		t.change('Regular', { wounds: 1 });
		expect(t.state('Regular')).toMatchObject({ wounds: 0, incapacitated: true });
		t.do({ type: 'next' });
		expect(roundOver(t.fight)).toBe(true);
		// Her Edges do not bear on the card: the Deuce stands.
		const f = t.deal('2S', 'AS');
		expect(f.units.map((u) => u.card)).toEqual(['2S', null]);
	});

	it('gives a Tactician a card to hand out (p. 45)', () => {
		const t = table(joiner(person('Major', { tactician: 1 })), joiner(regular, { side: 'heroes' }));
		t.deal('KS', '3S', 'AD');
		expect(t.fight.spare).toEqual([{ from: t.id('Major'), card: 'AD' }]);
		t.do({ type: 'give', from: t.id('Major'), card: 'AD', unit: t.unit('Regular').id });
		expect(t.unit('Regular').card).toBe('AD');
		expect(t.now).toBe('Regular');
		expect(t.fight.spare).toEqual([]);
		expect(() => t.do({ type: 'give', from: t.id('Major'), card: 'AD' })).toThrow(/used/);
	});

	it('deals in late arrivals, moves them between cards, and lets them leave', () => {
		const t = table(joiner(plain), joiner(regular, { count: 2 }));
		t.deal('KS', 'QS');
		t.do({ type: 'join', who: [joiner(regular, { count: 1 }), joiner(sergeant)] });
		// Another of the same kind acts with the rest.
		expect(t.fight.combatants.find((c) => c.name === 'Regular 3')!.unit).toBe(t.unit('Regular').id);
		expect(t.unit('Sergeant').card).toBeNull();
		t.deck = stacked('JS');
		t.do({ type: 'card', unit: t.unit('Sergeant').id });
		expect(t.unit('Sergeant').card).toBe('JS');
		t.do({ type: 'unit', ids: [t.id('Sergeant')], with: t.unit('Regular').id });
		expect(t.fight.units).toHaveLength(2);
		t.do({ type: 'unit', ids: [t.id('Regular 2')] });
		expect(t.unit('Regular 2').card).toBe('QS');
		t.do({ type: 'leave', ids: [t.id('Ada')] });
		expect(t.now).toBe('Regular');
		expect(() => t.do({ type: 'join', who: [joiner(plain), joiner(plain)] })).toThrow(/already/);
	});

	it('ends with what is momentary gone and Wounds kept', () => {
		const t = table(joiner(plain));
		t.change('Ada', {
			wounds: 2,
			shaken: true,
			prone: true,
			conditions: [{ name: 'fly', turns: 3 }]
		});
		t.do({ type: 'end' });
		expect(t.state('Ada')).toEqual({ ...freshState(plain), wounds: 2 });
		expect(() => t.deal()).toThrow(/over/);
	});
});

describe('the state of a combatant', () => {
	const s = freshState(plain);
	it('takes Wounds, Fatigue and distraction from Trait rolls (pp. 95, 100)', () => {
		const at = (patch: StatePatch, p = plain) => traitPenalty(changeState(s, patch, p), p);
		expect(at({})).toBe(0);
		expect(at({ wounds: 2, fatigue: 1 })).toBe(-3);
		expect(at({ wounds: 1, distracted: true })).toBe(-3);
		expect(at({ stunned: true, bound: true })).toBe(-2);
		expect(at({ wounds: 3 }, { ...plain, nerves: 2 })).toBe(-1);
		// Size gives more Wounds, but never more than −3.
		expect(at({ wounds: 5 }, { ...plain, maxWounds: 6 })).toBe(-3);
	});
	it('falls prone when Stunned (p. 106), and says what to roll first', () => {
		const hit = changeState(s, { stunned: true, shaken: true }, plain);
		expect(hit.prone).toBe(true);
		expect(startOfTurn(hit)).toHaveLength(2);
		expect(
			startOfTurn(changeState(hit, { incapacitated: true, bleedingOut: true }, plain))
		).toEqual(['Bleeding Out: Vigor roll, or dies (SWADE p. 95)']);
	});
	it('fires, runs dry and reloads from the loose rounds', () => {
		const [m4] = plain.gear.guns;
		let x = changeState(s, fire(s, m4!, 20), plain);
		x = changeState(x, fire(x, m4!, 20), plain);
		expect(x.guns[m4!.key]).toEqual({ loaded: 0 });
		x = changeState(x, reload(x, m4!), plain);
		// Fifty in all: thirty were in it and twenty loose.
		expect([x.guns[m4!.key]!.loaded, x.ammo['5.56mm']]).toEqual([20, 0]);
		// Silver rounds are a number of their own, and what was loaded goes back.
		x = changeState(x, { ammo: { 'silver 5.56mm': 10 } }, plain);
		x = changeState(x, reload(x, m4!, 'silver 5.56mm'), plain);
		expect(x.guns[m4!.key]).toEqual({ loaded: 10, ammo: 'silver 5.56mm' });
		expect(x.ammo).toEqual({ '5.56mm': 20, 'silver 5.56mm': 0 });
	});
	it('keeps every magazine on its own, and loses no round between them', () => {
		const m4: Gun = { ...plain.gear.guns[0]!, mag: true };
		const p = { ...plain, gear: { ...plain.gear, guns: [m4], spare: { '5.56mm': 100 } } };
		let x = freshState(p);
		const go = (patch: StatePatch) => {
			x = changeState(x, patch, p);
			return [loadedIn(x, m4).loaded, magsFor(x, m4).map((m) => m.loaded), x.ammo['5.56mm']];
		};
		const all = () => countOf(x, p, '5.56mm');
		expect(all()).toBe(100);
		go(addMag(x, m4));
		expect(go(fillMag(x, m4, 0))).toEqual([30, [30], 40]);
		expect(go(fire(x, m4, 18))).toEqual([12, [30], 40]);
		expect(all()).toBe(82);
		expect(go(swapMag(x, m4, 0))).toEqual([30, [12], 40]);
		expect(all()).toBe(82);
		expect(standing(x, p)).toEqual([
			'M4: 30 of 30 loaded, 1 more magazine: 12',
			'5.56mm: 82 (30 loaded, 12 in magazines, 40 loose)'
		]);
		expect(go(dropMag(x, m4, 0))).toEqual([30, [], 52]);
		expect(x.mags).toEqual({});
		// Silver stays in the magazine it was put in.
		go({ ammo: { 'silver 5.56mm': 10 } });
		go(addMag(x, m4));
		go(fillMag(x, m4, 0, 'silver 5.56mm'));
		go(swapMag(x, m4, 0));
		expect(loadedIn(x, m4)).toEqual({ loaded: 10, ammo: 'silver 5.56mm' });
		expect([all(), countOf(x, p, 'silver 5.56mm')]).toEqual([82, 10]);
		// Its gun taken off the list, what will not fit another is loose.
		const small: Gun = { ...m4, key: 'Other|Other', name: 'Other', capacity: 20 };
		const other = { ...p, gear: { ...p.gear, guns: [small] } };
		x = changeState(x, moveGun(x, m4.key, small), other);
		expect(strayGear(x, other).guns).toEqual([]);
		expect(countOf(x, other, '5.56mm')).toBe(82);
	});
	it('reads a state saved before there were magazines', () => {
		const { mags, ...old } = freshState(plain);
		expect(mags).toEqual({});
		expect(PlayState.parse(old)).toEqual(freshState(plain));
	});
	it('fills up freely where the loose rounds are not counted', () => {
		const npc = { ...s, ammo: {} };
		const [m4] = plain.gear.guns;
		const x = changeState(npc, fire(npc, m4!, 5), plain);
		const y = changeState(x, reload(x, m4!), plain);
		expect(y.guns[m4!.key]!.loaded).toBe(30);
		expect(y.ammo).toEqual({});
	});
	it('copes with a sheet that has gone down since', () => {
		const big = { ...plain, maxWounds: 5, powerPoints: 20 };
		const small = { ...plain, maxWounds: 3, powerPoints: 10 };
		const x = changeState(freshState(big), { wounds: 5, powerPoints: 18, bennies: 6 }, big);
		// Bennies may pass the number a session starts with, so they stay.
		expect(fitState(x, small)).toEqual({ ...x, wounds: 3, powerPoints: 10 });
		expect(fitState(x, big)).toEqual(x);
		// Spending a Benny hurts nobody, whatever the Wounds stand at.
		expect(changeState(x, { bennies: 5 }, small)).toMatchObject({
			wounds: 3,
			incapacitated: false,
			bennies: 5
		});
		// One Wound more than it can take still does.
		expect(changeState(fitState(x, small), { wounds: 4 }, small).incapacitated).toBe(true);
	});
	it('fits a combatant to a newer sheet, and says so', () => {
		const big = person('Ada', { powerPoints: 20, maxWounds: 5 });
		const t = table(joiner(big));
		t.change('Ada', { wounds: 5 });
		t.do({
			type: 'sheet',
			characterId: 'Ada',
			version: 2,
			profile: person('Ada', { powerPoints: 10 })
		});
		expect(t.state('Ada')).toMatchObject({ wounds: 3, powerPoints: 10, incapacitated: false });
		expect(t.steps.at(-1)!.text).toBe(
			'Ada now fights with version 2 of the sheet. Ada: Wounds 5 to 3; Power Points 20 to 10.'
		);
	});
	it('says what changed', () => {
		const x = changeState(
			s,
			{ wounds: 1, shaken: true, wear: { M4: 3 }, guns: { 'M4|M4': { loaded: 27 } } },
			plain
		);
		expect(describeChange(s, x, plain)).toBe(
			'Wounds 0 to 1; Shaken; M4 has 27 loaded; 47 left of 5.56mm; M4 at Wear 3'
		);
		expect(describeChange(s, s, plain)).toBe('');
		const old = changeState(s, { guns: { 'AK|AK': { loaded: 9 } }, wear: { AK: 1 } }, plain);
		expect(
			describeChange(
				old,
				changeState(old, { guns: { 'AK|AK': null }, wear: { AK: null } }, plain),
				plain
			)
		).toBe('AK no longer tracked; AK no longer tracked');
	});
	it('refuses a change that is not one', () => {
		for (const bad of [
			{ wounds: -1 },
			{ shaken: 'yes' },
			{ hp: 3 },
			{ wear: { M4: 11 } },
			{ bennies: 1.5 }
		])
			expect(StatePatch.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
		expect(StatePatch.safeParse({ wounds: 2, shaken: true, ammo: { '9mm': null } }).success).toBe(
			true
		);
	});
});

describe('what the sheet gives', () => {
	it('reads the veterans: Bennies, Edges, magazines and Wear', () => {
		const waylon = veteran('Waylon');
		expect(waylon.bennies).toBeGreaterThanOrEqual(3);
		expect(waylon.gear.guns.map((g) => [g.name, g.capacity, g.ammo])).toEqual([
			['M2022 Battle Rifle', 60, 'M2022 Battle Rifle rounds'],
			['M2022 GL', 2, 'M2022 GL rounds'],
			['M2022 Handgun', 40, 'M2022 Handgun rounds']
		]);
		expect(waylon.gear.wear.find((w) => w.start === 1)!.name).toBe('M2022 battle rifle with GL');
		const sven = veteran('Sven');
		expect(sven.gear.guns.find((g) => /MP5/.test(g.name))!.ammo).toBe('9mm');
	});
	it('makes one gun of one magazine, whatever the kinds of shell', () => {
		for (const p of [...veterans.map(profileOf), ...profiles.map((x) => profileOf(x.doc))]) {
			expect(new Set(p.gear.guns.map((g) => g.key)).size).toBe(p.gear.guns.length);
			expect(p.gear.guns.every((g) => g.capacity > 0 && !/ (belt|drum|pump)$/.test(g.ammo))).toBe(
				true
			);
		}
	});
	it('counts rounds however the gear list writes them, and changes nothing else in it', () => {
		const read = (...gear: string[]) => {
			const doc = { ...veterans[0]!, gear };
			const p = profileOf(doc);
			expect(gearAsIs(doc, freshState(p), p, rules)).toEqual(gear);
			return p.gear.spare;
		};
		expect(read('Hunting rifle, 40 rounds')).toEqual({ '.308': 40 });
		expect(read('M4 (40 rounds)', '20 silver rounds of 5.56mm')).toEqual({
			'5.56mm': 40,
			'silver 5.56mm': 20
		});
		// Two guns of one caliber draw on one count, and each entry gives it.
		const two = { ...veterans[0]!, gear: ['M4 (40 rounds)', 'M16 (30 rounds)'] };
		const both = profileOf(two);
		expect(gearAsIs(two, freshState(both), both, rules)).toEqual([
			'M4 (70 rounds, shared)',
			'M16 (70 rounds, shared)'
		]);
		expect(read('black-powder rifle (powder and ball for 40 shots)')).toEqual({ '.58 ball': 40 });
		// A profile's magazine is not a supply.
		expect(read('20mm cannon (50/100/200, 2d12, AP 4, RoF 4, 60 rounds)')).toEqual({});
		for (const doc of [...veterans, ...profiles.map((x) => x.doc)]) read(...doc.gear);
	});
	it('gives an Extra no Wounds and no Bennies', () => {
		expect(creature('covenant-regular')).toMatchObject({
			maxWounds: 0,
			bennies: 0,
			wildCard: false
		});
	});
	it('reads rounds issued with a weapon', () => {
		const doc = {
			...veterans[0]!,
			gear: ['lever-action rifle (40 rounds)', 'Beretta 92F (Wear 4)']
		};
		const p = profileOf(doc);
		expect(p.gear.spare).toEqual({ '.44-40': 40 });
		// Forty in all: fifteen in the rifle, which takes no magazine, and the rest loose.
		expect(freshState(p).ammo).toEqual({ '.44-40': 25 });
		expect(p.gear.guns.map((g) => [g.name, g.mag ?? false])).toEqual([
			['Lever-action rifle', false],
			['Beretta 92F', true]
		]);
		// Taken off the gear list, its state is found again rather than lost.
		const used = changeState(freshState(p), fire(freshState(p), p.gear.guns[0]!, 3), p);
		const without = profileOf({ ...doc, gear: ['Beretta 92F (Wear 4)'] });
		expect(gearAsIs(doc, used, p, rules)).toEqual([
			'lever-action rifle (37 rounds)',
			'Beretta 92F (Wear 4)'
		]);
		expect(strayGear(used, p)).toEqual({ guns: [], wear: [] });
		expect(strayGear(used, without).guns).toEqual([p.gear.guns[0]!.key]);
	});
});

describe('any fight at all', () => {
	const cast = [
		joiner(veteran('Don')),
		joiner(veteran('Waylon')),
		joiner(person('Quinn', { quick: true, extraCards: 1, tactician: 2 })),
		joiner(creature('covenant-sergeant')),
		joiner(creature('covenant-regular'), { count: 6 }),
		joiner(creature('werewolf'), { side: 'others' })
	];

	function ask(c: Chance, f: Fight): Ask {
		const who = c.pick(f.combatants);
		const unit = c.pick(f.units).id;
		const flagged = Object.fromEntries([[c.pick(FLAGS), c.next() < 0.6]]);
		const gun = who.profile.gear.guns[0];
		return c.pick<() => Ask>([
			() => ({ type: 'deal' }),
			() => ({ type: 'deal' }),
			() => ({ type: 'next' }),
			() => ({ type: 'next' }),
			() => ({ type: 'next' }),
			() => ({ type: 'next' }),
			() => ({ type: 'hold', unit }),
			() => ({ type: 'go', unit }),
			() => ({ type: 'card', unit, paidBy: c.next() < 0.5 ? who.id : 'pool' }),
			() => ({ type: 'card', unit }),
			() => (f.spare[0] ? { type: 'give', ...f.spare[0], unit } : { type: 'next' }),
			() => ({ type: 'change', id: who.id, patch: { wounds: who.state.wounds + c.between(0, 2) } }),
			() => ({ type: 'change', id: who.id, patch: flagged }),
			() => ({
				type: 'change',
				id: who.id,
				patch: gun ? fire(who.state, gun, c.between(1, 50)) : { fatigue: 1 }
			}),
			() => ({ type: 'change', id: who.id, patch: gun ? reload(who.state, gun) : { fatigue: 0 } }),
			() => ({
				type: 'change',
				id: who.id,
				patch: gun
					? c.pick([
							addMag(who.state, gun),
							fillMag(who.state, gun, 0),
							setMag(who.state, gun, 0, c.between(0, 60)),
							swapMag(who.state, gun, 0),
							dropMag(who.state, gun, 0)
						])
					: { fatigue: 0 }
			}),
			() => ({ type: 'unit', ids: [who.id], ...(c.next() < 0.5 ? { with: unit } : {}) }),
			() => ({ type: 'leave', ids: [who.id] }),
			() => ({ type: 'join', who: [c.pick(cast)].map((j) => ({ ...j, keep: false })) }),
			() => ({ type: 'pool', n: c.between(0, 5) })
		])();
	}

	/** What must be true of any fight, after any step. */
	function problems(step: Step, f: Fight): string[] {
		const out: string[] = [];
		const must = (ok: boolean, what: string) => {
			if (!ok) out.push(`${what} (${step.type})`);
		};
		must(step.text !== '', 'says nothing');
		const cards = f.units.flatMap((u) => (u.card ? [u.card] : []));
		if (step.type === 'deal') {
			must(new Set(cards).size === cards.length, 'one card dealt twice');
			must(
				[...cards, ...f.spare.map((x) => x.card)].every((c) => f.used.includes(c)),
				'a card in play is still in the deck'
			);
		}
		must(f.pool >= 0, 'pool below zero');
		must(new Set(f.turns).size === f.turns.length, 'a turn listed twice');
		must(
			f.units.every((u) => f.combatants.some((x) => x.unit === u.id)),
			'an empty turn'
		);
		for (const { unit, state, profile } of f.combatants) {
			must(
				f.units.some((u) => u.id === unit),
				'a combatant without a turn'
			);
			must(state.bennies >= 0, 'Bennies below zero');
			must(state.wounds <= profile.maxWounds, 'too many Wounds');
			must(
				Object.values(state.guns).every((g) => g.loaded >= 0),
				'loaded below zero'
			);
			must(
				Object.values(state.ammo).every((n) => n >= 0),
				'spare rounds below zero'
			);
		}
		// When the round is over, whoever has a card has acted, is on Hold, or is down.
		const waiting = (u: { id: string }) =>
			f.combatants.some(
				(x) => x.unit === u.id && !x.state.dead && !(x.state.incapacitated && !x.profile.wildCard)
			);
		if (roundOver(f))
			must(!f.units.some((u) => u.card && !u.done && !u.hold && waiting(u)), 'someone passed over');
		return out;
	}

	it('replays and undoes exactly, and never breaks the count of anything', () => {
		let steps = 0;
		const wrong: string[] = [];
		for (let seed = 0; seed < 1500; seed++) {
			const c = new Chance(`fight ${seed}`);
			const shuffled = () => c.order(DECK.map((x) => [x, 1] as const));
			let n = 0;
			const chance: Chances = {
				deck: shuffled,
				id: () => `x${++n}`,
				die: (sides) => c.between(1, sides)
			};
			const done: Step[] = [plan(emptyFight(), { type: 'join', who: cast }, chance)];
			const stood: Fight[] = [emptyFight(), apply(emptyFight(), done[0]!)];
			for (let i = 0; i < 40 && stood.at(-1)!.combatants.length; i++) {
				const f = stood.at(-1)!;
				let step: Step;
				try {
					step = plan(f, ask(c, f), chance);
				} catch (err) {
					if (err instanceof FightError) continue;
					throw err;
				}
				// A step is saved as JSON.
				step = JSON.parse(JSON.stringify(step));
				const next = apply(f, step);
				done.push(step);
				stood.push(next);
				steps++;

				for (const x of problems(step, next)) wrong.push(`seed ${seed}, step ${i}: ${x}`);
			}
			// Undo is leaving off the last step: every earlier state comes back the same.
			for (const cut of [done.length, done.length - 1, c.between(0, done.length)])
				expect(replay(done.slice(0, cut))).toEqual(stood[cut]);
		}
		expect(wrong).toEqual([]);
		expect(steps).toBeGreaterThan(20_000);
	}, 60_000);
	it('counts Jokers as Jokers', () => {
		expect(DECK.filter(isJoker).map(rankOf)).toEqual([15, 15]);
	});
});
