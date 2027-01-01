import { describe, expect, it } from 'vitest';
import { DECK } from '../combat/cards.ts';
import { plusses } from '../combat/roll.ts';
import { addDays } from './dates.ts';
import {
	BAND_RULES,
	BANDS,
	CONDITION_RULES,
	CONDITIONS,
	iceOn,
	readWeather,
	rollVigor,
	seasonOf,
	vigorMods,
	weatherLines,
	type Band,
	type Season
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
	])('%s is %s in winter, %s in November and March: %s', (card, drawn, mild, condition) => {
		expect(readWeather(card, 'winter')).toEqual({ band: drawn, condition });
		expect(readWeather(card, 'edge')).toEqual({ band: mild, condition });
	});
	it('reads every card of the winter as it did before the other seasons had tables', () => {
		const read = (season: Season) =>
			DECK.map((c) => {
				const w = readWeather(c, season);
				return `${c} ${w.band} ${w.condition}`;
			});
		const listed = (text: string) => text.trim().split(/;\s*|\n\s*/);
		expect(read('winter')).toEqual(
			listed(`
		AS mild clear; KS bitter snap; QS bitter snap; JS bitter snap; 10S cold clear; 9S cold clear
		8S cold clear; 7S hard clear; 6S hard clear; 5S hard clear; 4S bitter clear; 3S bitter clear
		2S bitter clear; AH mild overcast; KH hard ice; QH hard ice; JH hard ice; 10H cold overcast
		9H cold overcast; 8H cold overcast; 7H hard overcast; 6H hard overcast; 5H hard overcast; 4H bitter overcast
		3H bitter overcast; 2H bitter overcast; AD mild snow; KD hard blizzard; QD hard blizzard; JD hard blizzard
		10D cold snow; 9D cold snow; 8D cold snow; 7D hard snow; 6D hard snow; 5D hard snow
		4D bitter snow; 3D bitter snow; 2D bitter snow; AC mild wind; KC hard gale; QC hard gale
		JC hard gale; 10C cold wind; 9C cold wind; 8C cold wind; 7C hard wind; 6C hard wind
		5C hard wind; 4C bitter wind; 3C bitter wind; 2C bitter wind; RJ bitter unnatural; BJ bitter unnatural
		`)
		);
		expect(read('edge')).toEqual(
			listed(`
		AS mild clear; KS bitter snap; QS bitter snap; JS bitter snap; 10S mild clear; 9S mild clear
		8S mild clear; 7S cold clear; 6S cold clear; 5S cold clear; 4S hard clear; 3S hard clear
		2S hard clear; AH mild overcast; KH cold ice; QH cold ice; JH cold ice; 10H mild overcast
		9H mild overcast; 8H mild overcast; 7H cold overcast; 6H cold overcast; 5H cold overcast; 4H hard overcast
		3H hard overcast; 2H hard overcast; AD mild snow; KD cold blizzard; QD cold blizzard; JD cold blizzard
		10D mild snow; 9D mild snow; 8D mild snow; 7D cold snow; 6D cold snow; 5D cold snow
		4D hard snow; 3D hard snow; 2D hard snow; AC mild wind; KC cold gale; QC cold gale
		JC cold gale; 10C mild wind; 9C mild wind; 8C mild wind; 7C cold wind; 6C cold wind
		5C cold wind; 4C hard wind; 3C hard wind; 2C hard wind; RJ bitter unnatural; BJ bitter unnatural
		`)
		);
	});
	it('reads every card in every month, with nothing missing', () => {
		for (let m = 1; m <= 12; m++) {
			const season = seasonOf(`2046-${String(m).padStart(2, '0')}-15`);
			for (const card of DECK) {
				const w = readWeather(card, season);
				expect(BAND_RULES[w.band] && CONDITION_RULES[w.condition], card).toBeTruthy();
				expect(weatherLines(w).join(' '), card).not.toMatch(/undefined|NaN/);
			}
		}
	});
	it('never freezes from June to August, nor comes to 90°F', () => {
		const bands = new Set(DECK.map((c) => readWeather(c, 'summer').band));
		expect([...bands].sort()).toEqual(['cool', 'mild', 'warm']);
	});
	it('goes by the month alone', () => {
		expect(
			['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) =>
				seasonOf(`2046-${m}-15`)
			)
		).toEqual([
			...['winter', 'winter', 'edge', 'spring', 'spring', 'summer', 'summer', 'summer'],
			...['autumn', 'autumn', 'edge', 'winter']
		]);
	});
	it('never leaps more than one band from the end of a month to the next, for an ordinary card', () => {
		for (const [a, b] of [
			['2046-10-31', '2046-11-01'],
			['2046-11-30', '2046-12-01'],
			['2047-02-28', '2047-03-01'],
			['2047-03-31', '2047-04-01'],
			['2047-05-31', '2047-06-01'],
			['2047-08-31', '2047-09-01']
		] as const)
			for (const card of DECK.filter((c) => !/^[JQK]|J$/.test(c))) {
				const at = (d: string) => BANDS.indexOf(readWeather(card, seasonOf(d)).band);
				// An Ace is mild at the coldest, so from autumn's warm it has two to go.
				expect(Math.abs(at(a) - at(b)), `${card} ${a}`).toBeLessThanOrEqual(
					card.startsWith('A') ? 2 : 1
				);
			}
	});
	it.each([
		['3D', 'spring', 'cold', 'snow'],
		['6D', 'spring', 'mild', 'rain'],
		['JH', 'spring', 'mild', 'flood'],
		['KC', 'spring', 'cool', 'thunder'],
		['QS', 'spring', 'bitter', 'snap'],
		['3D', 'summer', 'mild', 'rain'],
		['9C', 'summer', 'warm', 'shower'],
		['AS', 'summer', 'warm', 'clear'],
		['QS', 'summer', 'mild', 'chill'],
		['JH', 'summer', 'cool', 'fog'],
		['4H', 'autumn', 'cold', 'overcast'],
		['9S', 'autumn', 'cool', 'clear'],
		['JH', 'autumn', 'cold', 'ice'],
		['RJ', 'summer', 'mild', 'soaking'],
		['BJ', 'summer', 'mild', 'soaking'],
		['BJ', 'spring', 'bitter', 'unnatural'],
		['RJ', 'autumn', 'bitter', 'unnatural']
	] as const)('%s in %s is %s: %s', (card, season, band, condition) => {
		expect(readWeather(card, season)).toEqual({ band, condition });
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
	it('grounds small drones in driving wind and most storms, and all in the worst', () => {
		const grounded = (says: string) =>
			CONDITIONS.filter((c) =>
				weatherLines({ band: 'cold', condition: c }).some((l) => l.startsWith(says))
			);
		expect(grounded('Small drones cannot fly')).toEqual([
			'wind',
			'snap',
			'ice',
			'soaking',
			'flood'
		]);
		expect(grounded('Drones cannot fly.')).toEqual(['blizzard', 'gale', 'fog', 'thunder']);
		expect(grounded('Nothing flies.')).toEqual(['unnatural']);
	});
});

describe("the day's Vigor roll: the worked example of Section 12", () => {
	const w = readWeather('6D', seasonOf('2046-11-26'));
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

describe("the day's Vigor roll out of the cold", () => {
	const day = { wet: 'soaked', rations: 'full', fought: false } as const;
	const sum = (band: Band) =>
		plusses(vigorMods({ band, condition: 'clear' }, day, { kit: true, own: [] }));
	it('counts the kit to 50°F, and being wet to 65°F', () => {
		expect(['cold', 'mild', 'cool', 'warm', 'hot'].map((b) => sum(b as Band))).toEqual([
			-2, 0, 0, 4, -2
		]);
	});
	it('says so', () => {
		expect(weatherLines({ band: 'hot', condition: 'rain' })).toEqual([
			"The day's Vigor roll: −2 for the weather.",
			'A cold-weather kit adds nothing.',
			'Fatigue from the heat goes only with cooling down (SWADE p. 128).',
			'Anyone outdoors is damp, which costs nothing in this warmth.'
		]);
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
