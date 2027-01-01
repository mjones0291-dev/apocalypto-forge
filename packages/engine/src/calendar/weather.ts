/**
 * The weather draw and what follows from it (Rules Reference, Section 12): one card at dawn, whose
 * value gives how cold it is and whose suit gives the rest. The month alone says which table the
 * card is read on. The caller draws: every function here is given the card, so the same card on the
 * same day always reads the same.
 */
import { isJoker, rankOf, type Card } from '../combat/cards.ts';
import {
	bestOf,
	plusses,
	rollTrait,
	type Plus,
	type Roller,
	type TraitRoll,
	type TypedRoll
} from '../combat/roll.ts';
import type { Trait } from '../dice.ts';
import { addDays } from './dates.ts';

/** The coldest first. */
export const BANDS = ['bitter', 'hard', 'cold', 'mild', 'cool', 'warm', 'hot'] as const;
export type Band = (typeof BANDS)[number];
interface BandRule {
	name: string;
	range: string;
	/** To the day's Vigor roll. */
	modifier: number;
	/** What wears people down. Above 50°F the cold is no risk, and a cold-weather kit no help. */
	risk?: 'cold' | 'heat';
	/** Warm enough that being wet costs nothing. */
	dries?: true;
}
export const BAND_RULES: Record<Band, BandRule> = {
	bitter: { name: 'Bitter', range: 'below −8°F', modifier: -4, risk: 'cold' },
	hard: { name: 'Hard cold', range: '−8 to 12°F', modifier: -2, risk: 'cold' },
	cold: { name: 'Cold', range: '13 to 32°F', modifier: 0, risk: 'cold' },
	mild: { name: 'Mild', range: '33 to 50°F', modifier: 2, risk: 'cold' },
	cool: { name: 'Cool', range: '51 to 65°F', modifier: 4 },
	warm: { name: 'Warm', range: '66 to 89°F', modifier: 4, dries: true },
	hot: { name: 'Hot', range: '90°F or more', modifier: -2, risk: 'heat', dries: true }
};

export const CONDITIONS = [
	'clear',
	'overcast',
	'snow',
	'wind',
	'snap',
	'ice',
	'blizzard',
	'gale',
	'rain',
	'shower',
	'chill',
	'soaking',
	'frost',
	'fog',
	'flood',
	'thunder',
	'unnatural'
] as const;
export type WeatherCondition = (typeof CONDITIONS)[number];

interface ConditionRule {
	name: string;
	/** What it takes from the day's Vigor roll, beside the band. */
	roll?: number;
	wet?: 'damp' | 'soaked';
	/** What is left of a day's travel. Left out for the unnatural blizzard, which has its own rule. */
	travel?: 1 | 0.5 | 0.25;
	radio?: true;
	/** Which drones it keeps on the ground. */
	drones?: 'small' | 'all';
	/** Whether the moon can be seen; left out where the rules do not say. */
	moon?: boolean;
	lines: string[];
}
export const CONDITION_RULES: Record<WeatherCondition, ConditionRule> = {
	clear: { name: 'Clear', travel: 1, moon: true, lines: [] },
	overcast: { name: 'Overcast', travel: 1, moon: false, lines: [] },
	snow: { name: 'Snow or sleet', wet: 'damp', travel: 0.5, moon: false, lines: [] },
	wind: { name: 'Driving wind', roll: -1, travel: 1, radio: true, drones: 'small', lines: [] },
	snap: { name: 'Killing cold snap', travel: 1, drones: 'small', moon: true, lines: [] },
	ice: {
		name: 'Freezing rain',
		wet: 'damp',
		travel: 0.5,
		drones: 'small',
		moon: false,
		lines: ['Ice on the roads: Driving at −2.']
	},
	blizzard: {
		name: 'Blizzard',
		wet: 'damp',
		travel: 0.25,
		drones: 'all',
		moon: false,
		lines: ['Vision reaches 10 yards. Beyond that it is Dark (SWADE p. 102).']
	},
	gale: {
		name: 'Gale',
		roll: -2,
		travel: 0.5,
		radio: true,
		drones: 'all',
		lines: []
	},
	rain: { name: 'Rain', wet: 'damp', travel: 1, moon: false, lines: [] },
	shower: { name: 'Thundershowers', wet: 'damp', travel: 1, radio: true, lines: [] },
	chill: { name: 'Raw cold snap', travel: 1, moon: true, lines: [] },
	soaking: {
		name: 'Cold, soaking rain',
		wet: 'soaked',
		travel: 0.5,
		drones: 'small',
		moon: false,
		lines: []
	},
	/** On no table: the GM sets it, since one in summer takes most of a harvest. */
	frost: { name: 'Killing frost', travel: 1, moon: true, lines: [] },
	fog: {
		name: 'Dense fog',
		travel: 0.5,
		drones: 'all',
		moon: false,
		lines: ['Vision reaches 10 yards. Beyond that it is Dark (SWADE p. 102).']
	},
	flood: {
		name: 'Flooding rain',
		wet: 'soaked',
		travel: 0.5,
		drones: 'small',
		moon: false,
		lines: ['Fords and low crossings are under water.']
	},
	thunder: {
		name: 'Severe thunderstorm',
		wet: 'soaked',
		travel: 0.5,
		radio: true,
		drones: 'all',
		moon: false,
		lines: []
	},
	unnatural: {
		name: 'Unnatural blizzard',
		wet: 'soaked',
		radio: true,
		moon: false,
		lines: [
			'Vision reaches a few yards.',
			'Each hour of travel takes a Survival roll at −4; a failure means lost.',
			'Nothing flies.'
		]
	}
};

/** The weather of one day. */
export interface Weather {
	band: Band;
	condition: WeatherCondition;
	/** The card it came from; none when the GM set it, or while a blizzard goes on. */
	card?: Card;
	/** A blizzard of several days: when it began, and how many days it has. */
	run?: { start: string; of: number };
	/** The GM keeps it from players for now. */
	held: boolean;
}

type Suit = 'S' | 'H' | 'D' | 'C';
type Kind = Pick<Weather, 'band' | 'condition'>;
interface SeasonTable {
	name: string;
	months: readonly number[];
	/** By the value of the card. */
	bands: { low: Band; middle: Band; high: Band; ace: Band };
	/** By the suit, on an ordinary day. */
	days: Record<Suit, WeatherCondition>;
	/** By the suit, when a face card makes it a storm. */
	storms: Record<Suit, Kind>;
	/** For 1d3 days. */
	joker: Kind;
}
const UNNATURAL = { band: 'bitter', condition: 'unnatural' } as const;
/**
 * Winter, and November and March, are Section 12. It says nothing of April to October, so those
 * three tables are the campaign's own: each a step warmer than the one before it in the year, for
 * a country where ash still dims the sun. Nothing on the summer table freezes, or no harvest would
 * ever come in: a summer frost, a hot day or an unnatural blizzard is for the GM to set by hand.
 */
export const SEASONS = {
	winter: {
		name: 'December to February',
		months: [12, 1, 2],
		bands: { low: 'bitter', middle: 'hard', high: 'cold', ace: 'mild' },
		days: { S: 'clear', H: 'overcast', D: 'snow', C: 'wind' },
		storms: {
			S: { band: 'bitter', condition: 'snap' },
			H: { band: 'hard', condition: 'ice' },
			D: { band: 'hard', condition: 'blizzard' },
			C: { band: 'hard', condition: 'gale' }
		},
		joker: UNNATURAL
	},
	edge: {
		name: 'November and March',
		months: [11, 3],
		bands: { low: 'hard', middle: 'cold', high: 'mild', ace: 'mild' },
		days: { S: 'clear', H: 'overcast', D: 'snow', C: 'wind' },
		storms: {
			S: { band: 'bitter', condition: 'snap' },
			H: { band: 'cold', condition: 'ice' },
			D: { band: 'cold', condition: 'blizzard' },
			C: { band: 'cold', condition: 'gale' }
		},
		joker: UNNATURAL
	},
	spring: {
		name: 'April and May',
		months: [4, 5],
		bands: { low: 'cold', middle: 'mild', high: 'cool', ace: 'warm' },
		days: { S: 'clear', H: 'overcast', D: 'rain', C: 'wind' },
		storms: {
			S: { band: 'bitter', condition: 'snap' },
			H: { band: 'mild', condition: 'flood' },
			D: { band: 'cold', condition: 'blizzard' },
			C: { band: 'cool', condition: 'thunder' }
		},
		joker: UNNATURAL
	},
	summer: {
		name: 'June to August',
		months: [6, 7, 8],
		bands: { low: 'mild', middle: 'cool', high: 'warm', ace: 'warm' },
		days: { S: 'clear', H: 'overcast', D: 'rain', C: 'shower' },
		storms: {
			S: { band: 'mild', condition: 'chill' },
			H: { band: 'cool', condition: 'fog' },
			D: { band: 'cool', condition: 'flood' },
			C: { band: 'warm', condition: 'thunder' }
		},
		joker: { band: 'mild', condition: 'soaking' }
	},
	autumn: {
		name: 'September and October',
		months: [9, 10],
		bands: { low: 'cold', middle: 'mild', high: 'cool', ace: 'warm' },
		days: { S: 'clear', H: 'overcast', D: 'rain', C: 'wind' },
		storms: {
			S: { band: 'bitter', condition: 'snap' },
			H: { band: 'cold', condition: 'ice' },
			D: { band: 'cold', condition: 'blizzard' },
			C: { band: 'cold', condition: 'gale' }
		},
		joker: UNNATURAL
	}
} as const satisfies Record<string, SeasonTable>;
export type Season = keyof typeof SEASONS;

export function seasonOf(date: string): Season {
	const month = Number(date.slice(5, 7));
	const all = Object.entries(SEASONS) as [Season, SeasonTable][];
	return all.find(([, t]) => t.months.includes(month))![0];
}

/** What a card means in that season. */
export function readWeather(card: Card, season: Season): Kind {
	const table: SeasonTable = SEASONS[season];
	if (isJoker(card)) return { ...table.joker };
	const rank = rankOf(card);
	const suit = card.at(-1) as Suit;
	if (rank >= 11 && rank <= 13) return { ...table.storms[suit] };
	const { low, middle, high, ace } = table.bands;
	const band = rank === 14 ? ace : rank <= 4 ? low : rank <= 7 ? middle : high;
	const condition = table.days[suit];
	// Rain falls as snow where it freezes.
	return { band, condition: condition === 'rain' && band === 'cold' ? 'snow' : condition };
}

/** SWADE p. 144, for eight hours on reasonable ground. */
const MILES = { foot: 24, horse: 30 };
const SHARE = { 1: '', 0.5: "Half a day's travel", 0.25: "A quarter of a day's travel" } as const;

/** What the weather does in play, in words. Nothing here is the GM's alone. */
export function weatherLines({ band, condition }: Pick<Weather, 'band' | 'condition'>): string[] {
	const c = CONDITION_RULES[condition];
	const b = BAND_RULES[band];
	const roll = b.modifier + (c.roll ?? 0);
	return [
		`The day's Vigor roll: ${roll === 0 ? 'no modifier' : roll < 0 ? `−${-roll}` : `+${roll}`} for the weather.`,
		...(b.risk === 'cold' ? [] : ['A cold-weather kit adds nothing.']),
		...(b.risk === 'heat'
			? ['Fatigue from the heat goes only with cooling down (SWADE p. 128).']
			: []),
		...(c.wet
			? [
					b.dries
						? `Anyone outdoors is ${c.wet}, which costs nothing in this warmth.`
						: `Anyone outdoors is ${c.wet} (${c.wet === 'damp' ? '−2' : '−4'}).`
				]
			: []),
		...(c.travel && c.travel < 1
			? [
					`${SHARE[c.travel]}: ${MILES.foot * c.travel} miles on foot, ${MILES.horse * c.travel} on horseback.`
				]
			: []),
		...(c.radio ? ['Radio does not reach beyond line of sight.'] : []),
		...c.lines,
		...(c.drones === 'all' ? ['Drones cannot fly.'] : []),
		...(c.drones === 'small'
			? ['Small drones cannot fly (Size −2 or smaller, about 25 lb or less).']
			: [])
	];
}

// ---- river ice ------------------------------------------------------------------------------

/** Days of hard cold or worse in a row before ice holds each. */
export const ICE = [
	{ days: 3, what: 'a person on foot' },
	{ days: 5, what: 'a horse' },
	{ days: 10, what: 'a loaded truck' }
] as const;
export interface Ice {
	/** Days in a row of hard cold or worse, this one counted. */
	days: number;
	/** It goes back to a day with no weather, so there may have been more. */
	open: boolean;
	holds: string[];
	next?: { days: number; what: string };
}
/** Undefined where the day has no weather: then nothing is known of it. */
export function iceOn(date: string, bandOf: (date: string) => Band | undefined): Ice | undefined {
	if (!bandOf(date)) return undefined;
	let days = 0;
	let band: Band | undefined;
	for (let day = date; days < 200; day = addDays(day, -1)) {
		band = bandOf(day);
		if (band !== 'bitter' && band !== 'hard') break;
		days++;
	}
	const next = ICE.find((i) => i.days > days);
	return {
		days,
		open: days > 0 && band === undefined,
		holds: ICE.filter((i) => i.days <= days).map((i) => i.what),
		...(next ? { next: { days: next.days, what: next.what } } : {})
	};
}

// ---- the day's Vigor roll ---------------------------------------------------------------------

export const WET = { dry: 0, damp: -2, soaked: -4 } as const;
export type Wet = keyof typeof WET;
export const RATIONS = { full: 0, short: -2, none: -4 } as const;
export type Rations = keyof typeof RATIONS;

/** What was so for everyone that day. */
export interface DayTerms {
	wet: Wet;
	rations: Rations;
	fought: boolean;
}
/** What is so for one of them. */
export interface Hardiness {
	kit: boolean;
	/** Wounds, Fatigue, an Edge or a Hindrance. */
	own: Plus[];
}
export function vigorMods(
	w: Pick<Weather, 'band' | 'condition'>,
	day: DayTerms,
	who: Hardiness
): Plus[] {
	const c = CONDITION_RULES[w.condition];
	const b = BAND_RULES[w.band];
	return [
		{ value: b.modifier, reason: b.name.toLowerCase() },
		{ value: c.roll ?? 0, reason: c.name.toLowerCase() },
		{ value: who.kit && b.risk === 'cold' ? 2 : 0, reason: 'cold-weather kit' },
		{ value: b.dries ? 0 : WET[day.wet], reason: day.wet },
		{ value: RATIONS[day.rations], reason: day.rations === 'none' ? 'no food' : 'short rations' },
		{ value: day.fought ? -2 : 0, reason: 'a fight' },
		...who.own
	].filter((p) => p.value !== 0);
}

export interface VigorResult {
	roll: TraitRoll;
	total: number;
	/** A failure is a level of Fatigue. */
	failed: boolean;
}
export function rollVigor(
	die: Trait,
	wildCard: boolean,
	mods: readonly Plus[],
	roller: Roller,
	typed?: TypedRoll
): VigorResult {
	const roll = rollTrait(die, 1, wildCard ? 6 : 0, roller, typed);
	const total = bestOf(roll) + plusses(mods);
	return { roll, total, failed: roll.crit || total < 4 };
}
