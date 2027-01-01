import { describe, expect, it } from 'vitest';
import { DECK } from '../combat/cards.ts';
import { plusses } from '../combat/roll.ts';
import { addDays } from './dates.ts';
import {
	iceOn,
	readingOf,
	readWeather,
	rollVigor,
	vigorMods,
	weatherLines,
	type Band
} from './weather.ts';

/** The dice in the order they are thrown. */
const dice =
	(...faces: number[]) =>
	() => {
		const n = faces.shift();
		if (n === undefined) throw new Error('No dice left.');
		return n;
	};

describe('the weather draw (Section 12)', () => {
	it.each([
		['2S', 'bitter', 'hard', 'clear'],
		['4H', 'bitter', 'hard', 'overcast'],
		['5D', 'hard', 'cold', 'snow'],
		['7C', 'hard', 'cold', 'wind'],
		['8S', 'cold', 'mild', 'clear'],
		['10H', 'cold', 'mild', 'overcast'],
		['AD', 'mild', 'mild', 'snow'],
		['JH', 'hard', 'cold', 'ice'],
		['QD', 'hard', 'cold', 'blizzard'],
		['KC', 'hard', 'cold', 'gale'],
		['JS', 'bitter', 'bitter', 'snap'],
		['RJ', 'bitter', 'bitter', 'unnatural'],
		['BJ', 'bitter', 'bitter', 'unnatural']
	])('%s is %s as drawn, %s one band milder: %s', (card, drawn, mild, condition) => {
		expect(readWeather(card, 'drawn')).toEqual({ band: drawn, condition });
		expect(readWeather(card, 'milder')).toEqual({ band: mild, condition });
	});
	it('reads every card of the deck', () => {
		for (const card of DECK) {
			const w = readWeather(card, 'drawn');
			expect(weatherLines(w).join(' '), card).not.toMatch(/undefined|NaN/);
		}
	});
	it('reads November and March one band milder, and leaves the rest of the year to the GM', () => {
		expect(
			['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) =>
				readingOf(`2046-${m}-15`)
			)
		).toEqual([
			'drawn',
			'drawn',
			'milder',
			...Array.from({ length: 7 }, () => undefined),
			'milder',
			'drawn'
		]);
	});
	it('says what each storm does', () => {
		expect(weatherLines({ band: 'hard', condition: 'gale' })).toEqual([
			"The day's Vigor roll: −4 for the weather.",
			"Half a day's travel: 12 miles on foot, 15 on horseback.",
			'Radio does not reach beyond line of sight.',
			'Drones cannot fly.'
		]);
		expect(weatherLines({ band: 'cold', condition: 'blizzard' })[2]).toBe(
			"A quarter of a day's travel: 6 miles on foot, 7.5 on horseback."
		);
	});
});

describe("the day's Vigor roll: the worked example of Section 12", () => {
	const w = readWeather('6D', readingOf('2046-11-26')!);
	const day = { wet: 'damp', rations: 'full', fought: true } as const;
	const mods = vigorMods(w, day, { kit: true, own: [] });

	it('is cold with snow, half travel, and −2 in all', () => {
		expect(w).toEqual({ band: 'cold', condition: 'snow' });
		expect(weatherLines(w)[2]).toContain('15 on horseback');
		expect(mods).toEqual([
			{ value: 2, reason: 'cold-weather kit' },
			{ value: -2, reason: 'damp' },
			{ value: -2, reason: 'a fight' }
		]);
	});
	it('has Ada succeed on a 6 and Cody fail on two 3s', () => {
		expect(rollVigor({ die: 8 }, true, mods, dice(6, 2))).toMatchObject({
			total: 4,
			failed: false
		});
		expect(rollVigor({ die: 6 }, true, mods, dice(3, 3))).toMatchObject({ total: 1, failed: true });
	});
	it('would be −4 on short rations, and −6 with no food at all', () => {
		const at = (rations: 'short' | 'none') =>
			plusses(vigorMods(w, { ...day, rations }, { kit: true, own: [] }));
		expect([at('short'), at('none')]).toEqual([-4, -6]);
	});
	it('fails on a Critical Failure whatever is added', () => {
		const plenty = [{ value: 10, reason: 'much' }];
		expect(rollVigor({ die: 8 }, true, plenty, dice(1, 1)).failed).toBe(true);
	});
});

describe('river ice', () => {
	const from = (bands: (Band | undefined)[]) => (date: string) => {
		for (let i = 0; i < bands.length; i++) if (addDays('2046-12-01', i) === date) return bands[i];
		return undefined;
	};
	it('holds a person after 3 days in a row, a horse after 5, a truck after 10', () => {
		const at = from([
			'cold',
			...Array.from({ length: 10 }, (_, i): Band => (i % 2 ? 'hard' : 'bitter'))
		]);
		const holds = (day: string) => iceOn(day, at)!.holds.length;
		expect(['2046-12-03', '2046-12-04', '2046-12-06', '2046-12-11'].map(holds)).toEqual([
			0, 1, 2, 3
		]);
		expect(iceOn('2046-12-03', at)).toEqual({
			days: 2,
			open: false,
			holds: [],
			next: { days: 3, what: 'a person on foot' }
		});
	});
	it('starts again after a milder day', () => {
		const at = from(['hard', 'hard', 'hard', 'cold', 'hard']);
		expect(iceOn('2046-12-04', at)!.days).toBe(0);
		expect(iceOn('2046-12-05', at)!.days).toBe(1);
	});
	it('does not guess at a day with no weather', () => {
		const at = from([undefined, 'hard', 'hard', undefined]);
		expect(iceOn('2046-12-03', at)).toMatchObject({ days: 2, open: true });
		expect(iceOn('2046-12-04', at)).toBeUndefined();
	});
});
