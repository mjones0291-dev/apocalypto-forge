import { describe, expect, it } from 'vitest';
import { DECK, type Card } from '../combat/cards.ts';
import {
	acceptDraft,
	amendDraft,
	applyCommunityStep,
	beginDraft,
	BREAKDOWNS,
	byHand,
	dieNow,
	DRAFTS,
	EVENTS,
	monthAfter,
	OPENING,
	outcomeOfDraft,
	replayCommunity,
	startCommunity,
	type Amendment,
	type ByHand,
	type Community,
	type CommunityChance,
	type CommunityStep,
	type DraftKind,
	type Figures
} from './index.ts';

/** Dice and cards in the order they are to come; running out is a mistake in the test. */
function chance(dice: number[] = [], cards: Card[] = []): CommunityChance & { left: number[] } {
	const left = [...dice];
	const deck = [...cards];
	return {
		left,
		die: (sides) => {
			const n = left.shift();
			if (n === undefined || n > sides) throw new Error(`No throw for a d${sides} (${n}).`);
			return n;
		},
		card: () => {
			const c = deck.shift();
			if (!c) throw new Error('No card.');
			return c;
		}
	};
}
const none = chance();

/** A community in its first month, and what is done to it. */
function table(figures: Partial<Figures> = {}, label = 'November 2046') {
	const start = { ...OPENING, ...figures };
	const steps: CommunityStep[] = [];
	let c = startCommunity(start);
	const take = (s: CommunityStep) => {
		steps.push(s);
		c = applyCommunityStep(c, s);
		return s;
	};
	const hand = (ask: ByHand) => take(byHand(c, ask));
	const roll = (
		kind: DraftKind,
		dice: number[] = [],
		amend: Amendment = {},
		cards: Card[] = [],
		of?: number
	) => {
		const luck = chance(dice, cards);
		const s = take(acceptDraft(c, amendDraft(c, beginDraft(c, kind, luck, of), amend, luck)));
		expect(luck.left).toEqual([]);
		return s;
	};
	hand({ do: 'month', label });
	return {
		hand,
		roll,
		steps,
		start,
		get now(): Community {
			return c;
		}
	};
}
const short = (t: { now: Community }) => t.now.shortages.map((s) => s.item ?? s.kind);

describe('the example of Section 15', () => {
	it('takes November from 110 food-days to 70', () => {
		const t = table();
		t.roll('growth', [5, 2]);
		expect(t.now.population).toBe(652);
		expect(t.now.food).toBe(110);
		t.roll('card', [4], {}, ['JC']);
		expect(t.now.food).toBe(90);
		// The GM rules it a hard year, so November is winter.
		t.roll('weeks', [], { answers: { winter: true } });
		expect(t.now.food).toBe(70);
		expect(t.now.months).toEqual([
			{ label: 'November 2046', growth: '+2', card: 'J♣, Food shortage', food: 70 }
		]);
	});
});

describe('the trade roll', () => {
	it('fails under 4, breaks even from 4, and gains 20 food-days from 8', () => {
		const at = (die: number[], figures: Partial<Figures> = {}, answers = { short: 'food' }) => {
			const t = table({ food: 50, ...figures });
			t.roll('trade', die, { answers });
			return t.now.food;
		};
		expect(at([2])).toBe(30);
		expect(at([3])).toBe(50);
		expect(at([7])).toBe(70);
		// It Aces, and has no Wild Die.
		expect(at([8, 1], { road: false })).toBe(70);
	});

	it('counts modifiers together to +2 at most and −4 at least', () => {
		const total = (figures: Partial<Figures>) => {
			const t = table({ ...OPENING, ...figures });
			const luck = chance([5]);
			return outcomeOfDraft(t.now, beginDraft(t.now, 'trade', luck)).lines[0];
		};
		expect(total({ agreements: ['Fort', 'Barge', 'Mill'] })).toContain('Total 7');
		const out = { herds: true, power: true, workshops: true, clinic: false };
		expect(total({ out })).toContain('Total 1');
		expect(total({ out: { ...out, herds: false, power: false } })).toContain('Total 4');
	});

	it('lets the GM switch any modifier, and adds one of their own outside the limit', () => {
		const t = table({ agreements: ['Fort', 'Barge'] });
		let d = beginDraft(t.now, 'trade', chance([3]));
		expect(outcomeOfDraft(t.now, d).mods.filter((m) => m.on).length).toBe(3);
		d = amendDraft(t.now, d, { mods: { watch: true, road: false } }, none);
		expect(outcomeOfDraft(t.now, d).lines[0]).toContain('Total 4');
		d = amendDraft(t.now, d, { mods: { watch: false, road: true } }, none);
		d = amendDraft(t.now, d, { other: { value: 3, reason: 'a fair' } }, none);
		expect(outcomeOfDraft(t.now, d).lines[0]).toContain('Total 8, a raise');
	});

	it('takes a Benny, and keeps the better roll', () => {
		const t = table({ road: false });
		const luck = chance([5, 2, 7]);
		let d = beginDraft(t.now, 'trade', luck);
		d = amendDraft(t.now, d, { benny: 'Waylon' }, luck);
		expect(outcomeOfDraft(t.now, d).lines[0]).toContain('Total 5');
		d = amendDraft(t.now, d, { benny: 'Don' }, luck);
		const said = outcomeOfDraft(t.now, d).lines[0];
		expect(said).toContain('5, then 2, then 7');
		expect(said).toContain('Total 7');
		expect(said).toContain('Waylon, Don');
		expect(() => amendDraft(t.now, d, { benny: ' ' }, luck)).toThrow('whose');
		const g = beginDraft(t.now, 'growth', chance([3]));
		expect(() => amendDraft(t.now, g, { benny: 'Don' }, luck)).toThrow('trade roll');
	});

	it('ends every shortage and strain on a success', () => {
		const t = table({ road: false });
		t.roll('trade', [1], { answers: { short: 'fuel' } });
		t.roll('council', [5], { answers: { what: 'a truck', kind: 'economy' } });
		t.roll('council', [5], { answers: { what: 'six rifles', kind: 'force' } });
		expect([dieNow(t.now, 'economy'), dieNow(t.now, 'force')]).toEqual([6, 10]);
		expect(short(t)).toEqual(['fuel']);
		t.roll('trade', [4]);
		expect([dieNow(t.now, 'economy'), dieNow(t.now, 'force')]).toEqual([8, 12]);
		expect(short(t)).toEqual([]);
	});

	it('cannot be made before the month has begun', () => {
		expect(() => beginDraft(startCommunity(OPENING), 'trade', none)).toThrow('Begin the month');
	});
});

describe('coming up short', () => {
	it('is not accepted until the players have chosen', () => {
		const t = table();
		const luck = chance([1, 4, 4, 9, 12]);
		let d = beginDraft(t.now, 'trade', luck);
		expect(() => acceptDraft(t.now, d)).toThrow('What goes short');
		// Three different things break: the second 4 is thrown again.
		d = amendDraft(t.now, d, { answers: { short: 'parts' } }, luck);
		expect(d.dice['breaks']!.faces).toEqual([4, 9, 12]);
		expect(() => acceptDraft(t.now, d)).toThrow('stays broken');
		// One that did not break is no answer.
		d = amendDraft(t.now, d, { answers: { stays: '5' } }, none);
		expect(() => acceptDraft(t.now, d)).toThrow('stays broken');
		d = amendDraft(t.now, d, { answers: { stays: '9', which: 'the blue Ford' } }, none);
		const after = applyCommunityStep(t.now, acceptDraft(t.now, d));
		expect(after.shortages).toMatchObject([{ kind: 'parts', item: 9, detail: 'the blue Ford' }]);
	});

	it('costs food at once for a truck, a tractor, or an icehouse without power', () => {
		const parts = (item: number, more = {}) => {
			const t = table();
			t.roll('trade', [1, 1, 8, 11], {
				answers: { short: 'parts', stays: String(item), ...more }
			});
			return t.now.food;
		};
		expect(parts(8)).toBe(105);
		expect(parts(11)).toBe(105);
		expect(parts(1, { backup: 'ice' })).toBe(110);
		expect(parts(1, { backup: 'fence' })).toBe(100);
	});

	it('leaves fuel short as well when the mill is still broken at a failed trade roll', () => {
		const t = table();
		t.roll('trade', [1, 3, 5, 6], { answers: { short: 'parts', stays: '3' } });
		t.hand({ do: 'month', label: 'December 2046' });
		t.roll('trade', [1], { answers: { short: 'food' } });
		expect(short(t)).toEqual([3, 'fuel']);
		// What is broken already does not break again.
		const luck = chance([1, 3, 1, 2, 5]);
		const d = amendDraft(
			t.now,
			beginDraft(t.now, 'trade', luck),
			{ answers: { short: 'parts' } },
			luck
		);
		expect(d.dice['breaks']!.faces).toEqual([1, 2, 5]);
		expect(() => amendDraft(t.now, d, { dice: { breaks: [1, 2, 3] } }, none)).toThrow('repeats');
	});

	it('is ended by what is brought home, or mended by hand', () => {
		const t = table({ road: false });
		t.roll('trade', [1], { answers: { short: 'fuel' } });
		t.roll('trade', [1, 5, 6, 7], { answers: { short: 'parts', stays: '5' } });
		const [fuel, pumps] = t.now.shortages;
		// Diesel does not mend pumps.
		const d = amendDraft(
			t.now,
			beginDraft(t.now, 'haul', none),
			{ answers: { goods: 'diesel', amount: 600, use: String(pumps!.id) } },
			none
		);
		expect(outcomeOfDraft(t.now, d).open).toHaveLength(1);
		t.roll('haul', [], { answers: { goods: 'diesel', amount: 600, use: String(fuel!.id) } });
		expect(short(t)).toEqual([5]);
		expect(t.now.food).toBe(110);
		t.hand({ do: 'fixed', id: pumps!.id, how: 'Runs on salvaged parts' });
		expect(short(t)).toEqual([]);
	});
});

describe('what is brought home', () => {
	it.each([
		['food', 10, 20],
		['cattle', 50, 20],
		['cattle', 1, 0.4],
		['silver', 1200, 20],
		['silver', 60, 1],
		['diesel', 600, 20],
		['parts', 1, 20]
	])('%s: %d is %d food-days', (goods, amount, worth) => {
		const t = table({ food: 0 });
		t.roll('haul', [], { answers: { goods, amount } });
		expect(t.now.food).toBe(worth);
	});

	it('stops at what the stores hold, and says what is over', () => {
		const t = table({ food: 145 });
		const s = t.roll('haul', [], { answers: { goods: 'food', amount: 10 } });
		expect(t.now.food).toBe(150);
		expect(s.lines.join(' ')).toContain('15 food-days more must be traded away');
	});

	it('lets the scrap silver end one shortage, once', () => {
		const t = table({ road: false });
		expect(() =>
			amendDraft(t.now, beginDraft(t.now, 'haul', none), { answers: { goods: 'scrap' } }, none)
		).toThrow('there is none');
		t.roll('trade', [1], { answers: { short: 'fuel' } });
		t.roll('haul', [], { answers: { goods: 'scrap', use: String(t.now.shortages[0]!.id) } });
		expect([short(t), t.now.scrap]).toEqual([[], 0]);
	});
});

describe('population growth', () => {
	it('brings 1d6 for a success and each raise, and loses 1d6 on a 1', () => {
		const at = (dice: number[], figures: Partial<Figures> = {}) => {
			const t = table(figures);
			t.roll('growth', dice);
			return t.now.population - 650;
		};
		expect(at([3])).toBe(0);
		expect(at([4, 6])).toBe(6);
		expect(at([8, 4, 2, 3, 4])).toBe(9);
		expect(at([1, 5])).toBe(-5);
	});

	it('charges 5 food-days for every 25 who come at once', () => {
		const t = table({ food: 100 });
		// An Ace that goes on: 8 + 8 + 8 + 8 + 5 = 37.
		t.roll('card', [8, 8, 8, 8, 5], {}, ['AH']);
		expect(t.now.population).toBe(687);
		expect(t.now.food).toBe(95);
	});
});

describe('the event card', () => {
	it('has an event for every card but the twos to nines', () => {
		for (const c of DECK) expect(c in EVENTS, c).toBe(!/^[2-9]/.test(c));
	});

	it('leaves things as they were on a two to nine, and keeps what waits for an event', () => {
		const t = table();
		t.roll('card', [], {}, ['KH']);
		t.roll('card', [], {}, ['10H']);
		// The festival ended with the next event.
		expect(t.now.lasting.map((l) => l.label)).toEqual(['Artistic success']);
		t.roll('card', [], {}, ['JS']);
		expect(t.now.lasting.map((l) => l.label)).toEqual(['Feud']);
		t.roll('card', [], {}, ['7S']);
		expect(t.now.lasting.map((l) => l.label)).toEqual(['Feud']);
		const s = t.roll('growth', [4]);
		expect(s.lines[0]).toContain('Total 3');
	});

	it('can be typed over, and is then rolled for afresh', () => {
		const t = table();
		const luck = chance([6, 3], ['QH']);
		let d = beginDraft(t.now, 'card', luck);
		d = amendDraft(t.now, d, { cards: { event: 'JC' } }, luck);
		expect(applyCommunityStep(t.now, acceptDraft(t.now, d)).food).toBe(95);
		// Back again, and the first throw still stands.
		d = amendDraft(t.now, d, { cards: { event: 'QH' } }, luck);
		expect(applyCommunityStep(t.now, acceptDraft(t.now, d)).food).toBe(140);
	});

	it.each<[Card, number[], Amendment['answers'], number, number]>([
		// card, dice, answers, change in population, change in food-days
		['AC', [2, 3, 4], { who: 'community' }, -7, 0],
		['AC', [4, 3], { who: 'community' }, -3, 0],
		['AC', [8], { who: 'community' }, 0, 0],
		['AD', [5], {}, 0, 25],
		['JD', [6], {}, 0, 30],
		['10D', [], {}, 0, 15],
		['10D', [], { fields: 2 }, 0, 10],
		['AS', [2, 8, 6], { who: 'community' }, -8, -30],
		['AS', [4, 6, 4], { who: 'community' }, -6, -20],
		['KS', [2, 6, 5, 4], { who: 'community' }, -4, -55],
		['KS', [4, 2], { who: 'community' }, 0, -10],
		['10S', [9, 5, 6], { who: 'community' }, 11, 0],
		['RJ', [], {}, 0, 0]
	])('%s with %j', (card, dice, answers, population, food) => {
		const t = table({ food: 100 });
		t.roll('card', dice, { answers }, [card]);
		expect([t.now.population - 650, t.now.food - 100]).toEqual([population, food]);
	});

	it('counts the clinic against an epidemic, which can go on', () => {
		const t = table();
		// +4: a 1 is a 5, a success.
		t.roll('card', [1, 6], {}, ['KC']);
		expect(t.now.population).toBe(644);
		expect(t.now.lasting).toEqual([]);
		t.hand({ do: 'set', figures: { ...t.now, out: { ...t.now.out, clinic: true } }, why: '' });
		t.roll('card', [3, 2, 2], {}, ['KC']);
		expect(t.now.population).toBe(640);
		const { id } = t.now.lasting[0]!;
		t.roll('trouble', [8, 1], {}, [], id);
		expect(t.now.population).toBe(640);
		expect(t.now.lasting).toEqual([]);
	});

	it('does not count the clinic as stocked without its refrigerators', () => {
		const t = table({ road: false });
		t.roll('trade', [1, 4, 5, 6], { answers: { short: 'parts', stays: '4' } });
		const o = outcomeOfDraft(t.now, beginDraft(t.now, 'card', chance([2, 1], ['KC'])));
		expect(o.mods.map((m) => m.on)).toEqual([true, false]);
	});

	it('leaves trouble to the characters until it is over', () => {
		const t = table();
		t.roll('card', [], { answers: { who: 'pcs' } }, ['10S']);
		const [squatters] = t.now.lasting;
		expect(squatters).toMatchObject({ trouble: 'squatters', economy: -1 });
		// They count against Economy meanwhile, and a failure leaves them there, once.
		expect(outcomeOfDraft(t.now, beginDraft(t.now, 'trade', chance([4]))).lines[0]).toContain(
			'Total 4'
		);
		t.roll('trouble', [1], {}, [], squatters!.id);
		expect(t.now.lasting).toHaveLength(1);
		t.hand({ do: 'over', id: squatters!.id, how: 'Moved on' });
		expect(t.now.lasting).toEqual([]);
	});

	it('puts a damaged building out of action until it is mended', () => {
		const t = table();
		t.roll('card', [], { answers: { building: 'The hospital', out: 'clinic' } }, ['QC']);
		expect(t.now.out.clinic).toBe(true);
		t.hand({ do: 'over', id: t.now.lasting[0]!.id, how: '' });
		expect(t.now.out.clinic).toBe(false);
	});

	it('ends bad weather with the month', () => {
		const t = table();
		t.roll('card', [], {}, ['10C']);
		expect(t.now.lasting).toHaveLength(1);
		t.hand({ do: 'month', label: 'December 2046' });
		expect(t.now.lasting).toEqual([]);
	});

	it('sets a work back, and a breakthrough doubles the pace', () => {
		const t = table();
		t.hand({ do: 'work', name: 'A mill', weeks: 10, feeds: true });
		const [mill] = t.now.works;
		t.roll('card', [3], { answers: { work: String(mill!.id) } }, ['QS']);
		expect(t.now.works[0]!.weeks).toBe(13);
		t.roll('card', [], {}, ['KD']);
		t.roll('weeks');
		expect(t.now.works[0]!.weeks).toBe(5);
		t.roll('labor', [3, 4]);
		expect(t.now.food).toBe(103);
		t.hand({ do: 'finished', id: mill!.id, raise: true });
		expect([t.now.works, t.now.morale]).toEqual([[], 10]);
	});
});

describe('weeks, the restock and running out', () => {
	it('takes 5 food-days a week for each of winter, a quarantine and the militia', () => {
		const t = table({}, 'January 2047');
		// January is winter without being told.
		t.roll('weeks');
		expect(t.now.food).toBe(90);
		t.roll('weeks', [], { answers: { weeks: 2, quarantine: true, militia: true } });
		expect(t.now.food).toBe(60);
	});

	it('restocks by ten times an Economy roll, to the limit', () => {
		const t = table({ food: 60 }, 'October 2046');
		t.roll('restock', [6]);
		expect(t.now.food).toBe(120);
	});

	it('counts the weeks without food, and starves at one worse for each', () => {
		const t = table({ food: 10 }, 'January 2047');
		t.roll('weeks');
		expect([t.now.food, t.now.weeksOut]).toEqual([0, 2]);
		// 5 − 2 = 3, a failure.
		t.roll('famine', [5, 4]);
		expect([t.now.population, t.now.morale]).toEqual([646, 6]);
		t.roll('famine', [6]);
		expect([t.now.population, t.now.morale]).toEqual([646, 4]);
		t.roll('haul', [], { answers: { goods: 'food', amount: 1 } });
		expect(t.now.weeksOut).toBe(0);
		expect(() => beginDraft(t.now, 'famine', none)).toThrow('food in the stores');
	});
});

describe('asking the council', () => {
	it('brings a shortage on characters who take it anyway', () => {
		const t = table();
		const luck = chance([2]);
		let d = beginDraft(t.now, 'council', luck);
		d = amendDraft(t.now, d, { answers: { what: 'a truck', kind: 'economy' } }, luck);
		expect(outcomeOfDraft(t.now, d).open).toEqual(['What the characters do']);
		d = amendDraft(t.now, d, { answers: { anyway: 'yes' } }, none);
		expect(outcomeOfDraft(t.now, d).open).toEqual(['What goes short']);
		d = amendDraft(t.now, d, { answers: { short: 'food' } }, none);
		expect(applyCommunityStep(t.now, acceptDraft(t.now, d)).food).toBe(90);
		d = amendDraft(t.now, d, { answers: { anyway: 'no' } }, none);
		expect(applyCommunityStep(t.now, acceptDraft(t.now, d)).food).toBe(110);
	});

	it('rolls Force without the modifiers of trade', () => {
		const t = table({ agreements: ['Fort'] });
		const luck = chance([4]);
		const d = amendDraft(
			t.now,
			beginDraft(t.now, 'council', luck),
			{ answers: { what: 'ten rifles', kind: 'force' } },
			luck
		);
		expect(outcomeOfDraft(t.now, d).mods).toEqual([]);
		expect(dieNow(applyCommunityStep(t.now, acceptDraft(t.now, d)), 'force')).toBe(10);
	});
});

describe('Coral Phoenix gear from the stock', () => {
	it('is dead on 1 or 2, and on 3 when there are only two', () => {
		const dead = (n: number, few: boolean) => {
			const t = table();
			const s = t.roll('gear', [n], { answers: { what: 'a radio', few } });
			return s.lines[0]!.includes('dead');
		};
		expect([dead(2, false), dead(3, false), dead(3, true), dead(4, true)]).toEqual([
			true,
			false,
			true,
			false
		]);
	});
});

describe('typed dice', () => {
	it('take totals for a roll that Aces, and refuse what cannot be thrown', () => {
		const t = table({ road: false });
		const luck = chance([1]);
		const d = beginDraft(t.now, 'trade', luck);
		const typed = amendDraft(t.now, d, { dice: { economy: [13] } }, none);
		expect(typed.dice['economy']).toEqual({ sides: 8, faces: [8, 5], typed: true });
		expect(() => amendDraft(t.now, d, { dice: { economy: [8] } }, none)).toThrow('Aces');
		const g = beginDraft(t.now, 'growth', chance([5, 2]));
		expect(() => amendDraft(t.now, g, { dice: { come: [7] } }, none)).toThrow('from 1 to 6');
		expect(() => amendDraft(t.now, g, { dice: { come: [1, 2] } }, none)).toThrow('1 number');
	});
});

describe('changes by hand', () => {
	it('say what is different, and refuse what cannot be', () => {
		const t = table();
		const figures: Figures = { ...t.now, morale: 10, agreements: [' Springfield ', 'Springfield'] };
		const s = t.hand({ do: 'set', figures, why: 'An attack is beaten off' });
		expect(s.lines).toEqual(['Morale: d8 to d10.', 'Trade agreement made: Springfield.']);
		expect(t.now.agreements).toEqual(['Springfield']);
		const set = (f: Partial<Figures>) => () =>
			byHand(t.now, { do: 'set', figures: { ...t.now, ...f }, why: '' });
		expect(set({})).toThrow('different');
		expect(set({ food: 151 })).toThrow('150');
		expect(set({ population: 1.5 })).toThrow('population');
		expect(set({ morale: 7 as 8 })).toThrow('d4 to a d12');
		expect(() => byHand(t.now, { do: 'pledged', id: 99, kept: true })).toThrow('no longer');
	});

	it('do not touch the lists when only figures are set', () => {
		const t = table();
		t.hand({ do: 'pledge', by: 'community', text: 'Seed corn for the Fort' });
		t.hand({ do: 'set', figures: { ...t.now, food: 90 }, why: '' });
		expect(t.now.pledges).toHaveLength(1);
		expect(t.now.months).toHaveLength(1);
		const [change] = t.steps.at(-1)!.changes;
		expect(change).toMatchObject({ do: 'set', figures: { food: 90 } });
		expect(JSON.stringify(change)).not.toContain('Seed corn');
	});

	it('name the month that follows', () => {
		expect(monthAfter('November 2046')).toBe('December 2046');
		expect(monthAfter('December 2046')).toBe('January 2047');
		expect(monthAfter('The long dark')).toBe('');
	});
});

describe('any run of months', () => {
	/** A small generator of its own, so that every run is the same. */
	const random = (seed: number) => () => {
		seed = (seed * 1103515245 + 12345) % 2147483648;
		return seed / 2147483648;
	};

	it('replays exactly, undoes exactly, and stays within its limits', () => {
		for (let run = 0; run < 60; run++) {
			const next = random(run + 1);
			const upTo = (n: number) => Math.floor(next() * n);
			const luck: CommunityChance = {
				die: (s) => 1 + upTo(s),
				card: () => DECK[upTo(DECK.length)]!
			};
			const start = { ...OPENING, food: upTo(150) };
			const steps: CommunityStep[] = [
				byHand(startCommunity(start), { do: 'month', label: 'December 2046' })
			];
			const states = [startCommunity(start)];
			states.push(applyCommunityStep(states[0]!, steps[0]!));
			for (let i = 0; i < 40; i++) {
				const c = states.at(-1)!;
				const kind = DRAFTS[upTo(DRAFTS.length)]!;
				const trouble = c.lasting.find((l) => l.trouble);
				if (kind === 'labor' && !c.works.some((w) => w.feeds)) {
					const s = byHand(c, { do: 'work', name: 'A wall', weeks: upTo(20), feeds: true });
					steps.push(s);
					states.push(applyCommunityStep(c, s));
					continue;
				}
				if ((kind === 'famine' && c.food > 0) || (kind === 'trouble' && !trouble)) continue;
				let d = beginDraft(c, kind, luck, trouble?.id);
				// Answer whatever is asked, until nothing is.
				for (let tries = 0; tries < 12; tries++) {
					const o = outcomeOfDraft(c, d);
					const answers = Object.fromEntries(
						o.questions.map((q) => [
							q.key,
							q.kind === 'one'
								? (q.value ??
									q.options.filter((x) => x.id !== 'scrap')[
										upTo(q.options.filter((x) => x.id !== 'scrap').length)
									]!.id)
								: q.kind === 'text'
									? 'something'
									: q.value
						])
					);
					d = amendDraft(c, d, { answers }, luck);
					if (!outcomeOfDraft(c, d).open.length) break;
				}
				const s = JSON.parse(JSON.stringify(acceptDraft(c, d))) as CommunityStep;
				steps.push(s);
				const after = applyCommunityStep(c, s);
				expect(after.food).toBeGreaterThanOrEqual(0);
				expect(after.food).toBeLessThanOrEqual(after.limit);
				expect(after.population).toBeGreaterThanOrEqual(0);
				expect(after.shortages.every((x) => x.kind === 'fuel' || x.item! in BREAKDOWNS)).toBe(true);
				expect(new Set(after.lasting.map((l) => l.id)).size).toBe(after.lasting.length);
				states.push(after);
			}
			states.forEach((s, i) => expect(replayCommunity(start, steps.slice(0, i))).toEqual(s));
		}
	});
});
