/**
 * A community's sheet and what a month does to it (Rules Reference, Section 15). It is the list
 * of its steps, as a fight is: each step holds the changes it made, so going through them again
 * never rolls anything, and taking the last one off undoes it exactly.
 */
import { DICE, stepTrait, type Die } from '../dice.ts';

/** Something that cannot be done, in words for the GM. */
export class CommunityError extends Error {}

export const MEASURES = ['morale', 'economy', 'force'] as const;
export type Measure = (typeof MEASURES)[number];
export const MEASURE_NAMES: Record<Measure, string> = {
	morale: 'Morale',
	economy: 'Economy',
	force: 'Force'
};

/** What the trade roll counts against a community while it is out of action. */
export const MAINSTAYS = ['herds', 'power', 'workshops', 'clinic'] as const;
export type Mainstay = (typeof MAINSTAYS)[number];
export const MAINSTAY_NAMES: Record<Mainstay, string> = {
	herds: 'The herds',
	power: 'The power supply',
	workshops: 'The workshops',
	clinic: 'The clinic'
};

export interface Shortage {
	id: number;
	kind: 'fuel' | 'parts';
	/** What is broken for want of parts: its number on the d12 table. */
	item?: number;
	detail?: string;
}

/** What an event leaves behind, and what ends it. */
export type Until =
	/** the next card that brings an event */
	| 'event'
	/** the next card, whatever it is */
	| 'card'
	| 'month'
	/** somebody dealing with it */
	| 'dealt';
export const TROUBLES = ['monsters', 'raiders', 'criminals', 'squatters', 'epidemic'] as const;
/** Trouble that the community can roll against again. */
export type Trouble = (typeof TROUBLES)[number];
export interface Lasting {
	id: number;
	label: string;
	detail?: string;
	until: Until;
	trouble?: Trouble;
	morale?: number;
	economy?: number;
	/** Building goes twice as fast. */
	fast?: true;
	/** What it has put out of action, for as long as it lasts. */
	out?: Mainstay;
}

export interface Work {
	id: number;
	name: string;
	/** Weeks of work left, where the GM keeps count. */
	weeks?: number;
	/** Its laborers eat from the stores. */
	feeds: boolean;
}
export interface Pledge {
	id: number;
	/** Made by the community, or to it. */
	by: 'community' | 'others';
	text: string;
}

export interface Month {
	label: string;
	trade?: string;
	growth?: string;
	card?: string;
	/** Food-days when it was last touched. */
	food: number;
}

export interface Community {
	population: number;
	food: number;
	/** The most food-days its stores hold. */
	limit: number;
	morale: Die;
	economy: Die;
	force: Die;
	/** Die types lost until a trade roll succeeds. */
	strain: { economy: number; force: number };
	/** The road to its market is open. */
	road: boolean;
	agreements: string[];
	out: Record<Mainstay, boolean>;
	/** Its herds, greenhouses and fields, which good weather feeds. */
	fields: number;
	/** Pounds of scrap silver. */
	scrap: number;
	shortages: Shortage[];
	lasting: Lasting[];
	works: Work[];
	pledges: Pledge[];
	/** Weeks gone by with nothing in the stores. */
	weeksOut: number;
	months: Month[];
	/** The number the next thing in a list gets. */
	next: number;
}

/** What the GM may set by hand, at the start or later. */
export type Figures = Pick<
	Community,
	'population' | 'food' | 'limit' | Measure | 'road' | 'agreements' | 'out' | 'fields' | 'scrap'
>;

/** Radio Hill's sheet at the start of play. */
export const OPENING: Figures = {
	population: 650,
	food: 110,
	limit: 150,
	morale: 8,
	economy: 8,
	force: 12,
	road: true,
	agreements: [],
	out: { herds: false, power: false, workshops: false, clinic: false },
	fields: 3,
	scrap: 100
};

const whole = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;
/** Food-days are kept to a tenth: a head of cattle is 0.4. */
export const tenth = (n: number) => Math.round(n * 10) / 10;

export function checkFigures(f: Figures): Figures {
	if (!whole(f.population, 1_000_000)) throw new CommunityError('Give the population as a number.');
	if (!whole(f.limit, 10_000)) throw new CommunityError('Give the storage limit as a number.');
	if (!Number.isFinite(f.food) || f.food < 0 || f.food > f.limit)
		throw new CommunityError(`Food-days go from 0 to what the stores hold, ${f.limit}.`);
	for (const m of MEASURES)
		if (!DICE.includes(f[m])) throw new CommunityError(`${MEASURE_NAMES[m]} is a d4 to a d12.`);
	if (!whole(f.fields, 100))
		throw new CommunityError('Give the herds, greenhouses and fields as a number.');
	if (!whole(f.scrap, 100_000)) throw new CommunityError('Give the scrap silver in pounds.');
	// Only these, whatever else came with them.
	const { population, limit, morale, economy, force, road, agreements, out, fields, scrap } = f;
	return {
		population,
		food: tenth(f.food),
		limit,
		morale,
		economy,
		force,
		road,
		agreements,
		out,
		fields,
		scrap
	};
}

export const startCommunity = (f: Figures): Community => ({
	...structuredClone(checkFigures(f)),
	strain: { economy: 0, force: 0 },
	shortages: [],
	lasting: [],
	works: [],
	pledges: [],
	weeksOut: 0,
	months: [],
	next: 1
});

/** The die a community rolls now, with any strain on it. */
export const dieNow = (c: Community, m: Measure): Die =>
	stepTrait({ die: c[m] }, m === 'morale' ? 0 : -c.strain[m]).die;

// ---- changes --------------------------------------------------------------------

export type Change =
	| { do: 'food'; n: number }
	| { do: 'people'; n: number }
	| { do: 'die'; which: Measure; n: number }
	| { do: 'strain'; which: 'economy' | 'force' }
	| { do: 'short'; short: Omit<Shortage, 'id'> }
	| { do: 'fixed'; id: number }
	/** A trade roll has succeeded: no shortage and no strain. */
	| { do: 'recover' }
	| { do: 'lasting'; it: Omit<Lasting, 'id'> }
	| { do: 'over'; id: number }
	/** Whatever lasted until this has ended. */
	| { do: 'until'; when: Until }
	| { do: 'out'; weeks: number }
	| { do: 'month'; label: string }
	| { do: 'mark'; what: 'trade' | 'growth' | 'card'; text: string }
	| { do: 'work'; id?: number; work: Omit<Work, 'id'> }
	| { do: 'worked'; id: number }
	| { do: 'pledge'; pledge: Omit<Pledge, 'id'> }
	| { do: 'pledged'; id: number }
	| { do: 'set'; figures: Partial<Figures> };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const without = <T extends { id: number }>(list: T[], id: number) =>
	list.filter((x) => x.id !== id);

function endLasting(c: Community, ends: (l: Lasting) => boolean): Community {
	const out = { ...c.out };
	for (const l of c.lasting) if (ends(l) && l.out) out[l.out] = false;
	return { ...c, out, lasting: c.lasting.filter((l) => !ends(l)) };
}

function changed(c: Community, x: Change): Community {
	switch (x.do) {
		case 'food': {
			const food = tenth(clamp(c.food + x.n, 0, c.limit));
			return { ...c, food, weeksOut: food > 0 ? 0 : c.weeksOut };
		}
		case 'people':
			return { ...c, population: Math.max(0, c.population + x.n) };
		case 'die':
			return { ...c, [x.which]: clamp(c[x.which] + 2 * x.n, 4, 12) as Die };
		case 'strain':
			return { ...c, strain: { ...c.strain, [x.which]: c.strain[x.which] + 1 } };
		case 'short':
			return { ...c, shortages: [...c.shortages, { id: c.next, ...x.short }], next: c.next + 1 };
		case 'fixed':
			return { ...c, shortages: without(c.shortages, x.id) };
		case 'recover':
			return { ...c, shortages: [], strain: { economy: 0, force: 0 } };
		case 'lasting': {
			const out = x.it.out ? { ...c.out, [x.it.out]: true } : c.out;
			return { ...c, out, lasting: [...c.lasting, { id: c.next, ...x.it }], next: c.next + 1 };
		}
		case 'over':
			return endLasting(c, (l) => l.id === x.id);
		case 'until':
			return endLasting(c, (l) => l.until === x.when);
		case 'out':
			return { ...c, weeksOut: c.weeksOut + x.weeks };
		case 'month':
			return { ...c, months: [...c.months, { label: x.label, food: c.food }] };
		case 'mark': {
			const last = c.months.at(-1);
			if (!last) return c;
			return { ...c, months: [...c.months.slice(0, -1), { ...last, [x.what]: x.text }] };
		}
		case 'work':
			return x.id === undefined
				? { ...c, works: [...c.works, { id: c.next, ...x.work }], next: c.next + 1 }
				: { ...c, works: c.works.map((w) => (w.id === x.id ? { id: w.id, ...x.work } : w)) };
		case 'worked':
			return { ...c, works: without(c.works, x.id) };
		case 'pledge':
			return { ...c, pledges: [...c.pledges, { id: c.next, ...x.pledge }], next: c.next + 1 };
		case 'pledged':
			return { ...c, pledges: without(c.pledges, x.id) };
		case 'set': {
			const next = { ...c, ...structuredClone(x.figures) };
			return { ...next, weeksOut: next.food > 0 ? 0 : c.weeksOut };
		}
	}
}

export function applyChange(c: Community, x: Change): Community {
	const next = changed(c, x);
	const last = next.months.at(-1);
	return last && last.food !== next.food
		? { ...next, months: [...next.months.slice(0, -1), { ...last, food: next.food }] }
		: next;
}

/** One thing that has happened. The title and lines are for everyone who may see the sheet. */
export interface CommunityStep {
	kind: string;
	title: string;
	lines: string[];
	changes: Change[];
	/** What the GM added for everyone to read, and for nobody else. */
	note?: string;
	gmNote?: string;
}

export const applyCommunityStep = (c: Community, s: CommunityStep): Community =>
	s.changes.reduce(applyChange, c);
export const replayCommunity = (start: Figures, steps: readonly CommunityStep[]): Community =>
	steps.reduce(applyCommunityStep, startCommunity(start));
