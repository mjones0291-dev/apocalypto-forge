import { describe, expect, it } from 'vitest';
import type { Card } from '../combat/cards.ts';
import { PlayState, type PlayProfile } from '../combat/state.ts';
import { runChain, type ChainSaved } from '../community/chain.ts';
import type { CommunityChance } from '../community/month.ts';
import { OPENING, replayCommunity, startCommunity, type Figures } from '../community/state.ts';
import {
	communityDues,
	daysBetween,
	healOver,
	mendingOf,
	typeHealing,
	winterDays,
	type Patient
} from './passing.ts';
import { addDays } from './dates.ts';

const station = { name: 'Radio Hill', lat: 37.7, lon: -91.5, utc: -6, daylight: false };
const profile = {
	wildCard: true,
	bennies: 3,
	powerPoints: 0,
	maxWounds: 3,
	nerves: 0
} as unknown as PlayProfile;
const patient = (wounds: number, more: Partial<Patient> = {}): Patient => ({
	state: PlayState.parse({ bennies: 3, powerPoints: 0, wounds, ammo: {}, guns: {} }),
	profile,
	die: { die: 8 },
	mending: mendingOf([]),
	from: '2046-11-01',
	to: '2046-11-30',
	fatigueOn: () => 0,
	...more
});
/** Each throw in turn: Vigor, then the Wild Die. */
const dice =
	(...n: number[]) =>
	() => {
		const d = n.shift();
		if (d === undefined) throw new Error('No throw left.');
		return d;
	};

describe('natural healing', () => {
	it('rolls every five days until the Wounds are gone', () => {
		// Two Wounds: 5 − 2 fails. 6 − 2 heals one. Then 7 − 1 heals the other.
		const h = healOver(patient(2), [], dice(5, 2, 6, 2, 7, 2));
		expect(h.rolls.map((r) => [r.date, r.total, r.healed, r.wounds])).toEqual([
			['2046-11-06', 3, 0, 2],
			['2046-11-11', 4, 1, 1],
			['2046-11-16', 6, 1, 0]
		]);
		expect(h.next).toBeUndefined();
	});
	it('heals two on a raise, and never more than there are', () => {
		const plain = healOver(patient(3, { to: '2046-11-06' }), [], dice(7, 5));
		expect(plain.rolls[0]).toMatchObject({ healed: 1 });
		const aced = healOver(patient(3, { to: '2046-11-06' }), [], dice(8, 4, 1));
		expect(aced.rolls[0]).toMatchObject({ total: 9, healed: 2, wounds: 1 });
		expect(healOver(patient(1), [], dice(8, 4, 1)).rolls[0]).toMatchObject({ healed: 1 });
	});
	it('makes a Wound more on a Critical Failure, and stops when that brings them down', () => {
		expect(healOver(patient(1, { to: '2046-11-06' }), [], dice(1, 1))).toMatchObject({
			wounds: 2,
			dying: false,
			next: '2046-11-06'
		});
		const down = healOver(patient(3), [], dice(1, 1));
		expect(down).toMatchObject({ wounds: 3, dying: true });
		expect(down.rolls).toHaveLength(1);
	});
	it('counts Fatigue on the day, Support, and Edges', () => {
		const h = healOver(
			patient(1, {
				mending: mendingOf(['fast-healer']),
				fatigueOn: (d) => (d < '2046-11-06' ? 1 : 0),
				other: { value: 1, reason: 'the doctor' },
				to: '2046-11-07'
			}),
			[],
			dice(2, 2, 2, 2)
		);
		// Every three days: 2 −1 −1 +2 +1, then without the Fatigue.
		expect(h.rolls.map((r) => [r.date, r.total])).toEqual([
			['2046-11-04', 3],
			['2046-11-07', 4]
		]);
	});
	it('knows what mends at another pace, or not at all', () => {
		expect(mendingOf(['regeneration-slow'])).toMatchObject({ every: 1, times: 1 });
		expect(mendingOf(['regeneration-fast-vampire'])).toMatchObject({ every: 1, times: 24 });
		expect(mendingOf(['cyborg', 'fast-healer']).every).toBeUndefined();
		const still = healOver(patient(2, { mending: mendingOf(['construct']) }), []);
		expect(still).toMatchObject({ wounds: 2, rolls: [] });
	});
	it('keeps its dice, and takes typed ones', () => {
		const p = patient(1, { to: '2046-11-06' });
		const thrown = [typeHealing(p, dice(), { dice: [3], wild: 2 })];
		expect(healOver(p, thrown).rolls[0]!.total).toBe(2);
		expect(healOver({ ...p, other: { value: 2, reason: 'x' } }, thrown).wounds).toBe(0);
		expect(() => healOver(p, [])).toThrow(/not been rolled/);
	});
	it('comes to the same one day at a time as all at once', () => {
		for (let seed = 1; seed < 200; seed++) {
			const roller = () => {
				let n = seed;
				return (sides: number) => ((n = (n * 48271) % 2147483647) % sides) + 1;
			};
			const whole = healOver(patient(3), [], roller());
			const one = roller();
			let at = patient(3, { to: '2046-11-01' });
			const wounds: number[] = [];
			for (let d = '2046-11-02'; d <= '2046-11-30'; d = addDays(d, 1)) {
				const h = healOver({ ...at, to: d }, [], one);
				wounds.push(...h.rolls.map((r) => r.wounds));
				at = {
					...at,
					from: h.next ?? d,
					state: { ...at.state, wounds: h.wounds }
				};
				if (h.dying) break;
			}
			expect(wounds).toEqual(whole.rolls.map((r) => r.wounds));
		}
	});
});

describe('days and weeks', () => {
	it('counts days and winter days', () => {
		expect(daysBetween('2046-10-29', '2047-01-01')).toBe(64);
		expect(winterDays('2046-11-28', '2046-12-03')).toBe(3);
		expect(winterDays('2047-02-27', '2047-03-09')).toBe(1);
	});
	it('puts the weeks, the new moons and the restock in order', () => {
		const { dues, weeksTo } = communityDues(station, '2046-10-20', '2046-12-31', '2046-10-20');
		expect(weeksTo).toBe('2046-12-29');
		expect(dues.map((d) => d.kind)).toContain('restock');
		expect([...dues].sort((a, b) => a.date.localeCompare(b.date))).toEqual(dues);
		const weeks = dues.filter((d) => d.kind === 'weeks');
		expect(weeks.reduce((n, w) => n + w.weeks, 0)).toBe(10);
		// Ends 1, 8, 15, 22 and 29 December: the first has most of its days in November.
		expect(weeks.filter((w) => w.winter).reduce((n, w) => n + w.weeks, 0)).toBe(4);
	});
	it('gives the same days however they are cut', () => {
		const flat = (from: string, to: string, weeks: string) => {
			const { dues, weeksTo } = communityDues(station, from, to, weeks);
			const out = dues.flatMap((d) =>
				d.kind === 'weeks' ? Array.from({ length: d.weeks }, () => `week ${d.winter}`) : [d.date]
			);
			return { out, weeksTo };
		};
		const whole = flat('2046-10-01', '2047-03-31', '2046-10-01');
		let [at, weeks] = ['2046-10-01', '2046-10-01'];
		const out: string[] = [];
		while (at < '2047-03-31') {
			const r = flat(at, addDays(at, 1), weeks);
			out.push(...r.out);
			[at, weeks] = [addDays(at, 1), r.weeksTo];
		}
		expect(out).toEqual(whole.out);
		expect(weeks).toBe(whole.weeksTo);
	});
});

describe('what comes due on a community sheet', () => {
	const luck = (throws: number[], cards: Card[] = []): CommunityChance => ({
		die: dice(...throws),
		card: () => cards.shift()!
	});
	const hill = (f: Partial<Figures> = {}) => startCommunity({ ...OPENING, ...f });
	const winter = (date: string, weeks: number) =>
		({ kind: 'weeks', date, weeks, winter: true }) as const;
	const jan = { kind: 'month', date: '2047-01-26', label: 'February 2047' } as const;

	it('works through a month on what the weeks before it left', () => {
		const c = runChain(
			hill(),
			[winter('2047-01-22', 3), jan, winter('2047-02-05', 2)],
			{},
			// Trade 5, Morale 3, and the card.
			luck([5, 3], ['5C'])
		);
		expect(c.open).toEqual([]);
		expect(c.items.map((i) => i.kind)).toEqual([
			'weeks',
			'month',
			'trade',
			'growth',
			'card',
			'weeks'
		]);
		expect(c.after.food).toBe(110 - 25);
		expect(c.after.months.at(-1)).toMatchObject({ label: 'February 2047', food: 85 });
		expect(replayCommunity(OPENING, c.steps)).toEqual(c.after);
	});
	it('leaves out what the GM leaves out, and needs no new dice the second time', () => {
		const dues = [winter('2047-01-22', 3), jan];
		const first = runChain(hill(), dues, {}, luck([5, 3], ['5C']));
		const kept: Record<string, ChainSaved> = structuredClone(first.saved);
		kept['weeks:2047-01-22'] = { ...kept['weeks:2047-01-22'], on: false };
		const again = runChain(hill(), dues, kept);
		expect(again.after.food).toBe(110);
		expect(again.steps).toHaveLength(first.steps.length - 1);
		kept['month:2047-01-26'] = { on: false };
		expect(runChain(hill(), dues, kept).steps).toHaveLength(0);
	});
	it('takes an answer, and asks until it has one', () => {
		// The trade roll fails, and something goes short.
		const short = runChain(hill({ road: false }), [jan], {}, luck([2, 3], ['5C']));
		expect(short.open).toEqual([expect.stringContaining('What goes short')]);
		const fuel = runChain(hill({ road: false }), [jan], short.saved, luck([]), {
			key: 'trade:2047-01-26',
			amendment: { answers: { short: 'fuel' } }
		});
		expect(fuel.open).toEqual([]);
		expect(fuel.after.shortages).toMatchObject([{ kind: 'fuel' }]);
	});
	it('does not begin a month or make a roll that the sheet has already', () => {
		const first = runChain(hill(), [jan], {}, luck([5, 3], ['5C']));
		expect(runChain(first.after, [jan], {}).items).toEqual([]);
	});
	it('rolls for hunger when the stores run out, and again with the next month', () => {
		const c = runChain(
			hill({ food: 10 }),
			[winter('2047-01-22', 3), winter('2047-01-25', 1), jan],
			{},
			// Hunger: an Ace and a raise. Trade, Morale, then hunger once more.
			luck([8, 3, 5, 3, 8, 4], ['5C'])
		);
		expect(c.items.map((i) => i.kind)).toEqual([
			'weeks',
			'famine',
			'weeks',
			'month',
			'trade',
			'growth',
			'card',
			'famine'
		]);
		expect(c.after.weeksOut).toBe(2);
	});
	it('throws again only the die that has become another', () => {
		const dues = [jan, { kind: 'month', date: '2047-02-24', label: 'March 2047' } as const];
		const first = runChain(hill(), dues, {}, luck([5, 3, 6, 3], ['5C', '6C']));
		const weaker = runChain(hill({ economy: 6 }), dues, first.saved, luck([4, 3]));
		expect(
			weaker.items.filter((i) => i.kind === 'trade').map((i) => i.draft!.dice.economy!)
		).toEqual([
			{ sides: 6, faces: [4] },
			{ sides: 6, faces: [3] }
		]);
	});
	it('offers a restock made already, but leaves it out', () => {
		const due = { kind: 'restock', date: '2046-10-31' } as const;
		expect(runChain(hill({ food: 20 }), [due], {}, luck([5])).after.food).toBe(70);
		expect(runChain(hill({ food: 20 }), [{ ...due, done: true }], {}, luck([5])).after.food).toBe(
			20
		);
	});
});
