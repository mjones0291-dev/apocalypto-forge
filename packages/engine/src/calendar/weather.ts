/**
 * The weather draw and what follows from it (Rules Reference, Section 12): one card at dawn, whose
 * value gives how cold it is and whose suit gives the rest. The caller draws: every function here
 * is given the card, so the same card on the same day always reads the same.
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

/** The coldest first, so that one milder is the next. */
export const BANDS = ['bitter', 'hard', 'cold', 'mild'] as const;
export type Band = (typeof BANDS)[number];
export const BAND_RULES: Record<Band, { name: string; range: string; modifier: number }> = {
	bitter: { name: 'Bitter', range: 'below −8°F', modifier: -4 },
	hard: { name: 'Hard cold', range: '−8 to 12°F', modifier: -2 },
	cold: { name: 'Cold', range: '13 to 32°F', modifier: 0 },
	mild: { name: 'Mild', range: '33 to 50°F', modifier: 2 }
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
	/** Whether the moon can be seen; left out where the rules do not say. */
	moon?: boolean;
	lines: string[];
}
export const CONDITION_RULES: Record<WeatherCondition, ConditionRule> = {
	clear: { name: 'Clear', travel: 1, moon: true, lines: [] },
	overcast: { name: 'Overcast', travel: 1, moon: false, lines: [] },
	snow: { name: 'Snow or sleet', wet: 'damp', travel: 0.5, moon: false, lines: [] },
	wind: { name: 'Driving wind', roll: -1, travel: 1, radio: true, lines: [] },
	snap: { name: 'Killing cold snap', travel: 1, moon: true, lines: [] },
	ice: {
		name: 'Freezing rain',
		wet: 'damp',
		travel: 0.5,
		moon: false,
		lines: ['Ice on the roads: Driving at −2.']
	},
	blizzard: {
		name: 'Blizzard',
		wet: 'damp',
		travel: 0.25,
		moon: false,
		lines: ['Vision reaches 10 yards. Beyond that it is Dark (SWADE p. 102).']
	},
	gale: {
		name: 'Gale',
		roll: -2,
		travel: 0.5,
		radio: true,
		lines: ['Drones cannot fly.']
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

/** As the card says, or one band milder. */
export const READINGS = ['drawn', 'milder'] as const;
export type Reading = (typeof READINGS)[number];
/** How a card is read in that month. Outside the winter the rules do not say. */
export function readingOf(date: string): Reading | undefined {
	const month = Number(date.slice(5, 7));
	if (month === 12 || month <= 2) return 'drawn';
	return month === 11 || month === 3 ? 'milder' : undefined;
}

const milder = (b: Band): Band => BANDS[Math.min(BANDS.indexOf(b) + 1, BANDS.length - 1)]!;
const ORDINARY: Record<string, WeatherCondition> = {
	S: 'clear',
	H: 'overcast',
	D: 'snow',
	C: 'wind'
};
const STORMS: Record<string, WeatherCondition> = { S: 'snap', H: 'ice', D: 'blizzard', C: 'gale' };

/** What a card means. Mild has nothing milder, so an Ace stays mild. */
export function readWeather(card: Card, reading: Reading): Pick<Weather, 'band' | 'condition'> {
	if (isJoker(card)) return { band: 'bitter', condition: 'unnatural' };
	const rank = rankOf(card);
	const suit = card.at(-1)!;
	const storm = rank >= 11 && rank <= 13;
	const condition = (storm ? STORMS : ORDINARY)[suit]!;
	// The Spades storm is bitter in any month.
	if (condition === 'snap') return { band: 'bitter', condition };
	const band: Band =
		rank === 14 ? 'mild' : storm ? 'hard' : rank <= 4 ? 'bitter' : rank <= 7 ? 'hard' : 'cold';
	return { band: reading === 'milder' ? milder(band) : band, condition };
}

/** SWADE p. 144, for eight hours on reasonable ground. */
const MILES = { foot: 24, horse: 30 };
const SHARE = { 1: '', 0.5: "Half a day's travel", 0.25: "A quarter of a day's travel" } as const;

/** What the weather does in play, in words. Nothing here is the GM's alone. */
export function weatherLines({ band, condition }: Pick<Weather, 'band' | 'condition'>): string[] {
	const c = CONDITION_RULES[condition];
	const roll = BAND_RULES[band].modifier + (c.roll ?? 0);
	return [
		`The day's Vigor roll: ${roll === 0 ? 'no modifier' : roll < 0 ? `−${-roll}` : `+${roll}`} for the weather.`,
		...(c.wet ? [`Anyone outdoors is ${c.wet} (${c.wet === 'damp' ? '−2' : '−4'}).`] : []),
		...(c.travel && c.travel < 1
			? [
					`${SHARE[c.travel]}: ${MILES.foot * c.travel} miles on foot, ${MILES.horse * c.travel} on horseback.`
				]
			: []),
		...(c.radio ? ['Radio does not reach beyond line of sight.'] : []),
		...c.lines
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
	return [
		{ value: BAND_RULES[w.band].modifier, reason: BAND_RULES[w.band].name.toLowerCase() },
		{ value: c.roll ?? 0, reason: c.name.toLowerCase() },
		{ value: who.kit ? 2 : 0, reason: 'cold-weather kit' },
		{ value: WET[day.wet], reason: day.wet },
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
