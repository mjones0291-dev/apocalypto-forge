/**
 * What a community rolls and what comes of it (Rules Reference, Section 15). A roll is a draft
 * until the GM accepts it: its dice are thrown once and kept, any of them can be typed over, and
 * the outcome is worked out from them each time. Community rolls Ace, and have no Wild Die.
 */
import { cardText, type Card } from '../combat/cards.ts';
import {
	dieRoll,
	plusses,
	plusText,
	raisesOver,
	signed,
	sum,
	type Roller
} from '../combat/roll.ts';
import { FightError } from '../combat/table.ts';
import {
	BREAKDOWNS,
	EVENTS,
	GOODS,
	MILL,
	PUMPS,
	REFRIGERATORS,
	SWITCHBOARD,
	UNIT,
	type Goods
} from './tables.ts';
import {
	applyChange,
	CommunityError,
	dieNow,
	MAINSTAY_NAMES,
	MAINSTAYS,
	MEASURE_NAMES,
	tenth,
	type Change,
	type Community,
	type CommunityStep,
	type Mainstay,
	type Measure,
	type Shortage,
	type Trouble
} from './state.ts';

export const DRAFTS = [
	/** the month's three, in their order */
	'trade',
	'growth',
	'card',
	'weeks',
	'labor',
	'restock',
	/** trouble from an earlier event, rolled against again */
	'trouble',
	'famine',
	'council',
	'haul',
	'gear'
] as const;
export type DraftKind = (typeof DRAFTS)[number];

export interface Thrown {
	sides: number;
	faces: number[];
	typed?: true;
}
export type Answer = string | number | boolean;
export interface CommunityDraft {
	kind: DraftKind;
	/** What the draft is about: a lasting trouble. */
	of?: number;
	answers: Record<string, Answer>;
	dice: Record<string, Thrown>;
	cards: Record<string, Card>;
	/** Modifiers turned the other way from how they start. */
	flipped: string[];
	/** One more modifier, of the GM's own. */
	other?: { value: number; reason: string };
	/** Bennies spent on the roll, each with what it came to. */
	again: { by: string; thrown: Thrown }[];
}

export interface CommunityModifier {
	id: string;
	label: string;
	value: number;
	on: boolean;
}
export type Question = { key: string; label: string; hint?: string } & (
	| { kind: 'one'; options: { id: string; label: string }[]; value?: string }
	| { kind: 'text'; value: string; needed: boolean }
	| { kind: 'number'; value: number; min: number; max: number; step?: number }
	| { kind: 'tick'; value: boolean }
);
/** Dice as they are shown, each of which can be typed over. */
export interface ShownDice {
	key: string;
	label: string;
	sides: number;
	faces: number[];
	/** It Aces, so it is typed as one total. */
	aces: boolean;
	typed: boolean;
}
export interface Outcome {
	title: string;
	lines: string[];
	changes: Change[];
	questions: Question[];
	/** Labels of the questions still to be answered. */
	open: string[];
	mods: CommunityModifier[];
	/** The roll with modifiers, if it has one: whether a modifier can be added, or a Benny spent. */
	roll: boolean;
	benny: boolean;
	dice: ShownDice[];
	cards: { key: string; label: string; card: Card }[];
}

/** Where chance comes from. The server's throws are kept in the draft. */
export interface CommunityChance {
	die: Roller;
	card: () => Card;
}

const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const people = (n: number) => some(n, 'person', 'people');
const days = (n: number) => some(n, 'food-day');
const LOOKS = { fail: -1, success: 0 } as const;

/** Works out one draft, on a copy of the community that takes each change as it comes. */
class Bench {
	now: Community;
	title = '';
	readonly out: Omit<Outcome, 'title'> = {
		lines: [],
		changes: [],
		questions: [],
		open: [],
		mods: [],
		roll: false,
		benny: false,
		dice: [],
		cards: []
	};
	readonly draft: CommunityDraft;
	private readonly chance: CommunityChance | undefined;

	/** With `chance`, dice and cards still missing are thrown and put in the draft. */
	constructor(c: Community, draft: CommunityDraft, chance?: CommunityChance) {
		this.now = c;
		this.draft = draft;
		this.chance = chance;
	}

	private luck(): CommunityChance {
		if (!this.chance) throw new CommunityError('Those dice have not been rolled yet.');
		return this.chance;
	}
	say(line: string): void {
		this.out.lines.push(line);
	}
	change(x: Change): void {
		this.now = applyChange(this.now, x);
		this.out.changes.push(x);
	}

	// ---- changes, each with its line ----

	food(n: number, why: string): void {
		const before = this.now.food;
		const want = tenth(n);
		if (!want) return;
		this.change({ do: 'food', n: want });
		const got = tenth(this.now.food - before);
		this.say(`Food-days ${signed(want)} (${why}): ${before} to ${this.now.food}.`);
		if (want > 0 && got < want)
			this.say(
				`The stores hold ${this.now.limit}. ${days(tenth(want - got))} more must be traded away before it spoils.`
			);
		if (before > 0 && this.now.food === 0) this.say('The stores are empty.');
	}
	people(n: number, why: string): void {
		const before = this.now.population;
		if (!n) return;
		this.change({ do: 'people', n });
		this.say(`Population ${signed(n)} (${why}): ${before} to ${this.now.population}.`);
		// Every 25 who come cost 5 food-days, once, until they are working.
		if (n >= 25) this.food(-5 * Math.floor(n / 25), 'feeding the newcomers until they are working');
	}

	// ---- questions ----

	one(
		key: string,
		label: string,
		options: { id: string; label: string }[],
		hint?: string
	): string | undefined {
		const said = this.draft.answers[key];
		const value = options.find((o) => o.id === said)?.id;
		this.out.questions.push({
			kind: 'one',
			key,
			label,
			options,
			...(hint ? { hint } : {}),
			...(value === undefined ? {} : { value })
		});
		if (value === undefined) this.out.open.push(label);
		return value;
	}
	text(key: string, label: string, needed = false, hint?: string): string {
		const said = this.draft.answers[key];
		const value = typeof said === 'string' ? said.trim() : '';
		this.out.questions.push({
			kind: 'text',
			key,
			label,
			value,
			needed,
			...(hint ? { hint } : {})
		});
		if (needed && !value) this.out.open.push(label);
		return value;
	}
	number(key: string, label: string, usual: number, max: number, step?: number): number {
		const said = this.draft.answers[key];
		const ok = typeof said === 'number' && Number.isFinite(said) && said >= 0 && said <= max;
		const value = ok ? (step ? said : Math.floor(said)) : usual;
		this.out.questions.push({
			kind: 'number',
			key,
			label,
			value,
			min: 0,
			max,
			...(step ? { step } : {})
		});
		return value;
	}
	tick(key: string, label: string, usual = false): boolean {
		const said = this.draft.answers[key];
		const value = typeof said === 'boolean' ? said : usual;
		this.out.questions.push({ kind: 'tick', key, label, value });
		return value;
	}

	// ---- dice and cards ----

	/** So many dice, added up. */
	dice(key: string, label: string, count: number, sides: number): number {
		const had = this.draft.dice[key];
		const faces = had?.faces.slice(0, count) ?? [];
		while (faces.length < count) faces.push(this.luck().die(sides));
		// What was thrown and is not needed now stays, in case it is again.
		if (!had || had.faces.length < count)
			this.draft.dice[key] = { sides, faces, ...(had?.typed ? { typed: true } : {}) };
		this.out.dice.push({ key, label, sides, faces, aces: false, typed: Boolean(had?.typed) });
		return sum(faces);
	}
	/** Different numbers, none of them in `not`. */
	different(key: string, label: string, count: number, sides: number, not: number[]): number[] {
		const had = this.draft.dice[key];
		if (!had) {
			const faces: number[] = [];
			while (faces.length < count) {
				const n = this.luck().die(sides);
				if (!faces.includes(n) && !not.includes(n)) faces.push(n);
			}
			this.draft.dice[key] = { sides, faces };
		}
		const { faces, typed } = this.draft.dice[key]!;
		if (new Set(faces).size < faces.length || faces.some((n) => not.includes(n)))
			throw new CommunityError('Roll repeats again, and anything that is broken already.');
		this.out.dice.push({ key, label, sides, faces, aces: false, typed: Boolean(typed) });
		return faces;
	}
	card(key: string, label: string): Card {
		const card = (this.draft.cards[key] ??= this.luck().card());
		this.out.cards.push({ key, label, card });
		return card;
	}

	/** A community's roll. Below 0 is a failure, and above it is raises. */
	roll(
		which: Measure,
		mods: Omit<CommunityModifier, 'on'>[] & { off?: string[] },
		how: { cap?: [number, number]; benny?: boolean } = {}
	): { total: number; degree: number } {
		const { draft } = this;
		const die = dieNow(this.now, which);
		const label = `${MEASURE_NAMES[which]}, d${die}`;
		draft.dice[which] ??= { sides: die, faces: dieRoll(die, this.luck().die) };
		const first = draft.dice[which];
		this.out.dice.push({
			key: which,
			label,
			sides: die,
			faces: first.faces,
			aces: true,
			typed: Boolean(first.typed)
		});
		draft.again.forEach((a, i) =>
			this.out.dice.push({
				key: `again:${i}`,
				label: `${label}, again (a Benny from ${a.by})`,
				sides: die,
				faces: a.thrown.faces,
				aces: true,
				typed: Boolean(a.thrown.typed)
			})
		);
		const shown = mods.map((m) => ({
			...m,
			on: !(mods.off ?? []).includes(m.id) !== draft.flipped.includes(m.id)
		}));
		this.out.mods.push(...shown);
		this.out.roll = true;
		this.out.benny = Boolean(how.benny);

		const counted = shown.filter((m) => m.on).map((m) => ({ value: m.value, reason: m.label }));
		const [min, max] = how.cap ?? [-Infinity, Infinity];
		const added = plusses(counted);
		const held = Math.min(max, Math.max(min, added));
		const other = draft.other?.value ? draft.other : undefined;
		// A Benny never makes a roll worse: the best one stands.
		const best = Math.max(sum(first.faces), ...draft.again.map((a) => sum(a.thrown.faces)));
		const total = best + held + (other?.value ?? 0);
		const degree = total < 4 ? LOOKS.fail : raisesOver(total, 4);
		const words = [
			...(counted.length ? [plusText(counted)] : []),
			...(held === added ? [] : [`${signed(held)} at ${held > 0 ? 'most' : 'least'}`]),
			...(other
				? [plusText([{ value: other.value, reason: other.reason || 'the GM’s word' }])]
				: [])
		];
		const thrown = [first, ...draft.again.map((a) => a.thrown)].map((t) => sum(t.faces));
		this.say(
			`${MEASURE_NAMES[which]} d${die}: ${thrown.join(', then ')}${words.length ? `; ${words.join('; ')}` : ''}. ` +
				`Total ${total}, ${degreeText(degree)}.` +
				(draft.again.length ? ` Bennies: ${draft.again.map((a) => a.by).join(', ')}.` : '')
		);
		return { total, degree };
	}
}

export const degreeText = (degree: number) =>
	degree < 0
		? 'a failure'
		: degree === 0
			? 'a success'
			: degree === 1
				? 'a raise'
				: `${degree} raises`;

// ---- modifiers --------------------------------------------------------------------

type Mods = Omit<CommunityModifier, 'on'>[] & { off?: string[] };
const broken = (c: Community, item: number) =>
	c.shortages.some((s) => s.kind === 'parts' && s.item === item);

const fromEvents = (c: Community, which: 'morale' | 'economy'): Mods =>
	c.lasting.flatMap((l) =>
		l[which] ? [{ id: `lasting:${l.id}`, label: l.label, value: l[which] }] : []
	);
const moraleMods = (c: Community): Mods => [
	...fromEvents(c, 'morale'),
	...(broken(c, PUMPS) ? [{ id: 'pumps', label: 'No water pumps', value: -1 }] : [])
];
const TRADE_CAP: [number, number] = [-4, 2];
function tradeMods(c: Community): Mods {
	const mods: Mods = [
		...(c.road ? [{ id: 'road', label: 'The road to market is open', value: 1 }] : []),
		...c.agreements.map((a, i) => ({
			id: `agreement:${i}`,
			label: `Trade agreement: ${a}`,
			value: 1
		})),
		{ id: 'watch', label: 'The watch well above its usual strength', value: -1 },
		...MAINSTAYS.filter((m) => c.out[m]).map((m) => ({
			id: `out:${m}`,
			label: `${MAINSTAY_NAMES[m]} out of action`,
			value: -2
		})),
		...fromEvents(c, 'economy')
	];
	mods.off = ['watch'];
	return mods;
}

// ---- shortages --------------------------------------------------------------------

export const shortageText = (s: Pick<Shortage, 'kind' | 'item' | 'detail'>): string => {
	const name =
		s.kind === 'fuel'
			? 'Fuel: 100 gallons for the characters, counting what is in their tanks'
			: (BREAKDOWNS[s.item ?? 0]?.name ?? 'Something broken');
	return s.detail ? `${name} (${s.detail})` : name;
};

/** The players choose what goes short; the GM enters it. */
function comeUpShort(b: Bench): void {
	const fuel = b.now.shortages.some((s) => s.kind === 'fuel');
	const already = b.now.shortages.flatMap((s) => (s.item ? [s.item] : []));
	const parts = Math.min(3, Object.keys(BREAKDOWNS).length - already.length);
	const how = b.one('short', 'What goes short', [
		{ id: 'food', label: `Food: ${UNIT} food-days from the stores, at once` },
		...(fuel ? [] : [{ id: 'fuel', label: 'Fuel: 100 gallons for the characters' }]),
		...(parts ? [{ id: 'parts', label: 'Parts: three things break, and one stays broken' }] : [])
	]);
	if (how === 'food') return b.food(-UNIT, 'sold to pay for everything else');
	if (how === 'fuel') {
		b.change({ do: 'short', short: { kind: 'fuel' } });
		b.say('Fuel is short: 100 gallons for the characters, counting what is in their tanks.');
		return;
	}
	if (how !== 'parts') return;
	const items = b.different('breaks', 'What breaks', parts, 12, already);
	const said = b.one(
		'stays',
		'Which one stays broken',
		items.map((n) => ({ id: String(n), label: `${BREAKDOWNS[n]!.name}. ${BREAKDOWNS[n]!.effect}` }))
	);
	b.say(`Broken: ${items.map((n) => BREAKDOWNS[n]!.name).join('; ')}.`);
	if (!said) return;
	const item = Number(said);
	const what = BREAKDOWNS[item]!;
	const detail = what.which ? b.text('which', what.which) : '';
	b.change({ do: 'short', short: { kind: 'parts', item, ...(detail ? { detail } : {}) } });
	b.say(`${what.name}${detail ? ` (${detail})` : ''} cannot be mended yet. ${what.effect}`);
	if (what.food) b.food(-what.food, what.name);
	if (item === SWITCHBOARD) {
		const runs = b.one('backup', 'The backup generator runs', [
			{ id: 'ice', label: 'The icehouse' },
			{ id: 'fence', label: 'The fence lights: the icehouse loses 10 food-days' }
		]);
		if (runs === 'fence') b.food(-10, 'the icehouse without power');
	}
}

// ---- the month ----------------------------------------------------------------------

function trade(b: Bench): void {
	const mill = broken(b.now, MILL);
	const { total, degree } = b.roll('economy', tradeMods(b.now), { cap: TRADE_CAP, benny: true });
	const what = degree < 0 ? 'comes up short' : degree ? 'gains' : 'breaks even';
	b.title = `Trade roll: the community ${what}`;
	b.change({ do: 'mark', what: 'trade', text: `${total}, ${degreeText(degree)}` });
	if (degree < 0) {
		if (mill && !b.now.shortages.some((s) => s.kind === 'fuel')) {
			b.change({ do: 'short', short: { kind: 'fuel' } });
			b.say(
				'No fuel has been made since the mill or the processor broke, so fuel is short as well.'
			);
		}
		return comeUpShort(b);
	}
	const { shortages, strain } = b.now;
	b.change({ do: 'recover' });
	if (shortages.length)
		b.say(`No longer short or broken: ${shortages.map(shortageText).join('; ')}.`);
	if (strain.economy || strain.force) b.say('The strain is over.');
	if (degree > 0) b.food(UNIT, 'a good month’s trade');
}

function growth(b: Bench): void {
	b.title = 'Population growth';
	const { total, degree } = b.roll('morale', moraleMods(b.now));
	let text = 'nobody';
	if (total <= 1) {
		const n = b.dice('left', 'People who leave', 1, 6);
		b.people(-n, 'people leave');
		text = signed(-n);
	} else if (degree >= 0) {
		const n = b.dice('come', 'People who come', degree + 1, 6);
		b.people(n, 'newcomers');
		text = signed(n);
	} else b.say('Nobody new comes.');
	b.change({ do: 'mark', what: 'growth', text });
}

function card(b: Bench): void {
	const c = b.card('event', 'The month’s card');
	const event = EVENTS[c];
	b.title = event ? `${cardText(c)}: ${event.name}` : `${cardText(c)}: no event`;
	b.change({
		do: 'mark',
		what: 'card',
		text: event ? `${cardText(c)}, ${event.name}` : cardText(c)
	});
	b.change({ do: 'until', when: 'card' });
	if (!event) return b.say('Nothing out of the ordinary this month.');
	b.change({ do: 'until', when: 'event' });
	happen(b, c);
}

function happen(b: Bench, c: Card): void {
	const d = (key: string, label: string, count: number, sides: number) =>
		b.dice(`${c}:${key}`, label, count, sides);
	switch (c) {
		case 'RJ':
		case 'BJ':
		case 'JH':
			return b.say(
				c === 'RJ'
					? 'Something out of the ordinary is on its way.'
					: c === 'BJ'
						? 'A stranger with a name comes to the community.'
						: 'A neighbor comes with a proposal, for the characters to negotiate.'
			);
		case 'AC':
			return arise(b, 'monsters', 'Monsters prowl nearby');
		case 'AS':
			return arise(b, 'raiders', 'Raiders');
		case 'KS':
			return arise(b, 'criminals', 'Criminals');
		case '10S':
			return arise(b, 'squatters', 'Squatters');
		case 'KC':
			return face(b, 'epidemic', 'Epidemic');
		case 'QC': {
			const building = b.text('building', 'Which building is damaged', true);
			const out = b.one('out', 'What that puts out of action', [
				{ id: 'none', label: 'Nothing the trade roll counts' },
				...MAINSTAYS.filter((m) => !b.now.out[m]).map((m) => ({ id: m, label: MAINSTAY_NAMES[m] }))
			]);
			b.change({
				do: 'lasting',
				it: {
					label: 'Damaged building',
					...(building ? { detail: building } : {}),
					until: 'dealt',
					...(out && out !== 'none' ? { out: out as Mainstay } : {})
				}
			});
			return b.say(
				`${building || 'A building'} is damaged, and no use until it is mended: a quarter of the time and materials it took to build.`
			);
		}
		case 'JC':
			return b.food(-5 * d('food', 'Food lost, × 5', 1, 6), 'a food shortage');
		case 'QH':
			return b.food(5 * d('food', 'Food gained, × 5', 1, 6), 'a surplus');
		case '10C':
			b.change({ do: 'lasting', it: { label: 'Bad weather', until: 'month' } });
			return b.say('While traveling this month, treat terrain as one step closer to difficult.');
		case 'AD':
		case 'JD': {
			const { total } = b.roll('economy', fromEvents(b.now, 'economy'));
			return b.food(5 * Math.max(0, total), c === 'AD' ? 'a boom' : 'new resources');
		}
		case 'KD':
			b.change({
				do: 'lasting',
				it: { label: 'Project breakthrough', until: 'event', fast: true }
			});
			return b.say('Building goes twice as fast until the next event.');
		case 'QD': {
			const find = b.card('find', 'The find, on the Scrounging tables');
			return b.say(
				`A find is offered to the characters: ${cardText(find)} on the Scrounging tables.`
			);
		}
		case '10D':
			return b.food(
				5 * b.number('fields', 'Herds, greenhouses and fields', b.now.fields, 100),
				'good weather'
			);
		case 'AH': {
			const { total } = b.roll('morale', moraleMods(b.now));
			return b.people(Math.max(0, total), 'immigrants');
		}
		case 'KH':
			b.change({ do: 'lasting', it: { label: 'Festival', until: 'event', morale: 2 } });
			return b.say('+2 to Morale rolls until the next event.');
		case '10H':
			b.change({ do: 'lasting', it: { label: 'Artistic success', until: 'card', morale: 1 } });
			return b.say('+1 to Morale rolls until next month’s card.');
		case 'JS':
			b.change({ do: 'lasting', it: { label: 'Feud', until: 'event', morale: -1 } });
			return b.say('−1 to Morale rolls until the next event.');
		case 'QS': {
			const { works } = b.now;
			if (!works.length) return b.say('No work is in progress, so there is nothing to spoil.');
			const said = b.one(
				'work',
				'Which work is damaged',
				works.map((w) => ({ id: String(w.id), label: w.name }))
			);
			const n = d('weeks', 'Weeks lost', 1, 4);
			const work = works.find((w) => String(w.id) === said);
			if (!work) return;
			const { id, ...rest } = work;
			if (rest.weeks !== undefined)
				b.change({ do: 'work', id, work: { ...rest, weeks: rest.weeks + n } });
			return b.say(`${work.name} is set back ${some(n, 'week')}.`);
		}
	}
}

/** Trouble that either the characters go out to meet or the community rolls Force against. */
function arise(b: Bench, trouble: Trouble, label: string): void {
	const who = b.one('who', 'Who deals with it', [
		{ id: 'pcs', label: 'The characters' },
		{ id: 'community', label: 'The community, with a Force roll' }
	]);
	if (who === 'community') return face(b, trouble, label);
	if (who === 'pcs') {
		stay(b, trouble, label);
		b.say('It lasts until the characters have dealt with it.');
	}
}
function stay(b: Bench, trouble: Trouble, label: string): void {
	// Already there, from an earlier event.
	if (b.draft.of !== undefined) return;
	b.change({
		do: 'lasting',
		it: { label, until: 'dealt', trouble, ...(trouble === 'squatters' ? { economy: -1 } : {}) }
	});
}
const over = (b: Bench) => {
	if (b.draft.of !== undefined) b.change({ do: 'over', id: b.draft.of });
};

/** The community's own roll against it. */
function face(b: Bench, trouble: Trouble, label: string): void {
	const d = (key: string, text: string, count: number, sides: number) =>
		b.dice(`${trouble}:${key}`, text, count, sides);
	if (trouble === 'epidemic') {
		const mods: Mods = [
			{ id: 'staffed', label: 'The clinic has its doctor', value: 2 },
			{ id: 'stocked', label: 'The clinic is stocked', value: 2 },
			...fromEvents(b.now, 'economy')
		];
		mods.off = b.now.out.clinic
			? ['staffed', 'stocked']
			: broken(b.now, REFRIGERATORS)
				? ['stocked']
				: [];
		const { degree } = b.roll('economy', mods);
		if (degree < 0) {
			b.people(-d('lost', 'People lost', 2, 6), 'the epidemic');
			stay(b, trouble, label);
			return b.say('It goes on into next month.');
		}
		if (degree === 0) b.people(-d('dead', 'People lost', 1, 6), 'the epidemic');
		over(b);
		return b.say('The epidemic is over.');
	}
	const { degree } = b.roll('force', []);
	const why = label.toLowerCase();
	switch (trouble) {
		case 'monsters':
			if (degree < 0) b.people(-d('lost', 'People killed', 2, 4), why);
			else if (degree === 0) b.people(-d('dead', 'People killed', 1, 4), why);
			break;
		case 'raiders':
			if (degree < 0) {
				b.people(-d('lost', 'People lost', 1, 8), why);
				b.food(-5 * d('food', 'Food lost, × 5', 1, 6), why);
			} else if (degree === 0) {
				b.people(-d('dead', 'People lost', 1, 6), why);
				b.food(-5 * d('some', 'Food lost, × 5', 1, 4), why);
			}
			break;
		case 'criminals':
			if (degree < 0) {
				b.food(-5 * d('food', 'Food lost, × 5', 2, 6), why);
				b.people(-d('lost', 'People lost', 1, 4), why);
			} else if (degree === 0) b.food(-5 * d('some', 'Food lost, × 5', 1, 4), why);
			// A crime wave does not go on by itself, whatever the roll.
			over(b);
			return b.say(degree < 0 ? 'They are not caught.' : 'They are dealt with.');
		case 'squatters':
			if (degree > 0) b.people(d('join', 'People who join', 2, 6), 'squatters who settle in');
			break;
	}
	if (degree < 0) {
		stay(b, trouble, label);
		return b.say('The trouble goes on into next month.');
	}
	over(b);
	b.say('The trouble is over.');
}

// ---- the rest -----------------------------------------------------------------------

/** The month a label names, 1 to 12. */
export function monthIn(label: string): number | undefined {
	const at = MONTHS.findIndex((m) => label.toLowerCase().includes(m.slice(0, 3).toLowerCase()));
	return at < 0 ? undefined : at + 1;
}
const MONTHS =
	'January February March April May June July August September October November December'.split(
		' '
	);
/** "November 2046" gives "December 2046". */
export function monthAfter(label: string): string {
	const m = monthIn(label);
	const year = /\b\d{4}\b/.exec(label)?.[0];
	if (!m) return '';
	return `${MONTHS[m % 12]}${year ? ` ${m === 12 ? Number(year) + 1 : year}` : ''}`;
}

const A_WEEK = 5;
function weeks(b: Bench): void {
	const month = monthIn(b.now.months.at(-1)?.label ?? '');
	const n = b.number('weeks', 'Weeks', 4, 10);
	const uses = [
		b.tick(
			'winter',
			'Winter: December to February, and November or March in a hard year',
			month !== undefined && [12, 1, 2].includes(month)
		) && 'winter',
		b.tick('quarantine', 'The gate is shut for a quarantine') && 'the quarantine',
		b.tick('militia', 'The whole militia is at its posts') && 'the militia called out'
	].filter((x) => x !== false);
	b.title = `${some(n, 'week')} go${n === 1 ? 'es' : ''} by`;
	const fast = b.now.lasting.some((l) => l.fast);
	let food = b.now.food;
	let out = 0;
	for (let i = 0; i < n; i++) {
		if (food === 0) out++;
		food = Math.max(0, food - A_WEEK * uses.length);
	}
	for (const why of uses) b.food(-A_WEEK * n, `${some(n, 'week')} of ${why}`);
	if (out) {
		b.change({ do: 'out', weeks: out });
		b.say(`Out of food for ${some(b.now.weeksOut, 'week')}.`);
	}
	for (const { id, ...w } of b.now.works) {
		if (!w.weeks) continue;
		const left = Math.max(0, w.weeks - n * (fast ? 2 : 1));
		b.change({ do: 'work', id, work: { ...w, weeks: left } });
		b.say(`${w.name}: ${left ? `${some(left, 'week')} of work left` : 'the work is done'}.`);
	}
	if (!b.out.changes.length) b.say('The stores are as they were.');
}

function labor(b: Bench): void {
	b.title = 'Feeding the laborers';
	const works = b.now.works.filter((w) => w.feeds);
	if (!works.length) throw new CommunityError('No large work is being fed from the stores.');
	for (const w of works) b.food(-b.dice(`labor:${w.id}`, w.name, 2, 6), w.name);
}

function restock(b: Bench): void {
	b.title = 'The autumn restock';
	const { total } = b.roll('economy', fromEvents(b.now, 'economy'));
	b.food(10 * Math.max(0, total), 'the slaughter and the harvest trading');
}

function famine(b: Bench): void {
	b.title = 'Out of food';
	if (b.now.food > 0) throw new CommunityError('There is food in the stores.');
	const n = b.number('out', 'Weeks without food', b.now.weeksOut, 60);
	const { degree } = b.roll('economy', [
		...(n ? [{ id: 'out', label: `${some(n, 'week')} without food`, value: -n }] : []),
		...fromEvents(b.now, 'economy')
	]);
	if (degree > 0) return b.say('Enough is scraped together, and spirits stay up.');
	if (degree < 0) b.people(-b.dice('starve', 'People who die', 1, 6), 'starvation and exposure');
	const was = b.now.morale;
	b.change({ do: 'die', which: 'morale', n: -1 });
	b.say(
		b.now.morale === was
			? `Morale is as low as it goes, d${was}.`
			: `Morale drops from d${was} to d${b.now.morale}.`
	);
}

function council(b: Bench): void {
	const what = b.text('what', 'What is asked for', true);
	const kind = b.one('kind', 'What kind of thing', [
		{ id: 'economy', label: 'Goods, vehicles, food or money: Economy' },
		{ id: 'force', label: 'Fighters or heavy weapons: Force' }
	]) as 'economy' | 'force' | undefined;
	b.title = `Asking the council${what ? `: ${what}` : ''}`;
	if (!kind) return;
	const { degree } =
		kind === 'economy'
			? b.roll('economy', tradeMods(b.now), { cap: TRADE_CAP })
			: b.roll('force', []);
	if (degree > 0) return b.say('Yes, and without strain.');
	if (degree === 0) {
		const was = dieNow(b.now, kind);
		b.change({ do: 'strain', which: kind });
		return b.say(
			`Yes, but it is a strain: ${MEASURE_NAMES[kind]} goes from d${was} to d${dieNow(b.now, kind)} until a trade roll succeeds.`
		);
	}
	b.say('No.');
	const taken = b.one('anyway', 'What the characters do', [
		{ id: 'no', label: 'They accept it' },
		{ id: 'yes', label: 'They take it anyway: the community comes up short' }
	]);
	if (taken !== 'yes') return;
	b.say('The characters take it anyway, and the community comes up short.');
	comeUpShort(b);
}

function haul(b: Bench): void {
	b.title = 'Brought home';
	const kinds = Object.keys(GOODS) as Goods[];
	const kind = b.one('goods', 'What is brought home', [
		...kinds.map((k) => ({ id: k, label: GOODS[k].label })),
		...(b.now.scrap
			? [{ id: 'scrap', label: `The scrap silver, all ${b.now.scrap} lb, sold` }]
			: [])
	]) as Goods | 'scrap' | undefined;
	if (!kind) return;
	const amount = kind === 'scrap' ? 0 : b.number('amount', 'How much', 0, 1_000_000, 0.1);
	const worth = kind === 'scrap' ? UNIT : tenth(amount * GOODS[kind].each);
	const goods = kind === 'scrap' ? 'The scrap silver' : `${GOODS[kind].label}: ${amount}`;
	const ends = kind !== 'scrap' && 'ends' in GOODS[kind] ? GOODS[kind].ends : undefined;
	const money = kind === 'scrap' || kind === 'silver';
	const can = b.now.shortages.filter((s) => money || s.kind === ends);
	if (kind === 'scrap' && !can.length)
		throw new CommunityError('Sold, the scrap silver ends a shortage, and there is none.');
	const use =
		can.length === 0
			? 'stores'
			: b.one(
					'use',
					'What it is for',
					[
						...(kind === 'scrap' ? [] : [{ id: 'stores', label: `The stores: ${days(worth)}` }]),
						...can.map((s) => ({
							id: String(s.id),
							label: `To end a shortage. ${shortageText(s)}`
						}))
					],
					kind === 'scrap'
						? undefined
						: `It is worth ${days(worth)}. Ending a shortage takes about ${UNIT}.`
				);
	if (use === undefined) return;
	b.say(`${goods}.`);
	if (kind === 'scrap') b.change({ do: 'set', figures: { scrap: 0 } });
	const short = can.find((s) => String(s.id) === use);
	if (!short) return b.food(worth, 'brought home');
	b.change({ do: 'fixed', id: short.id });
	b.say(`No longer short or broken: ${shortageText(short)}.`);
	if (worth > UNIT) b.food(worth - UNIT, 'what was left over');
}

function gear(b: Bench): void {
	const what = b.text('what', 'Which kind of Coral Phoenix gear', true);
	const few = b.tick('few', 'The community has only two of them');
	const n = b.dice('gear', 'Does it work', 1, 6);
	b.title = `From the Coral Phoenix stock${what ? `: ${what}` : ''}`;
	b.say(`d6: ${n}. ${n <= (few ? 3 : 2) ? 'The piece is dead.' : 'It works.'}`);
}

function trouble(b: Bench): void {
	const l = b.now.lasting.find((x) => x.id === b.draft.of);
	if (!l?.trouble) throw new CommunityError('That is over already.');
	b.title = `${l.label}, again`;
	face(b, l.trouble, l.label);
}

const WORK: Record<DraftKind, (b: Bench) => void> = {
	trade,
	growth,
	card,
	weeks,
	labor,
	restock,
	trouble,
	famine,
	council,
	haul,
	gear
};

// ---- a draft from start to finish ---------------------------------------------------

function work(c: Community, draft: CommunityDraft, chance?: CommunityChance): Outcome {
	const b = new Bench(c, draft, chance);
	try {
		WORK[draft.kind](b);
	} catch (err) {
		// The dice have their own words for what cannot be typed.
		if (err instanceof FightError) throw new CommunityError(err.message);
		throw err;
	}
	return { title: b.title, ...b.out };
}

/** Throw whatever the draft now needs and does not have. The draft given is left as it was. */
function fill(c: Community, draft: CommunityDraft, chance: CommunityChance): CommunityDraft {
	const next = structuredClone(draft);
	work(c, next, chance);
	return next;
}

export function beginDraft(
	c: Community,
	kind: DraftKind,
	chance: CommunityChance,
	of?: number
): CommunityDraft {
	if (['trade', 'growth', 'card'].includes(kind) && !c.months.length)
		throw new CommunityError('Begin the month first.');
	return fill(
		c,
		{
			kind,
			...(kind === 'trouble' && of !== undefined ? { of } : {}),
			answers: {},
			dice: {},
			cards: {},
			flipped: [],
			again: []
		},
		chance
	);
}

/** What the draft comes to as it stands. It never rolls. */
export const outcomeOfDraft = (c: Community, draft: CommunityDraft): Outcome =>
	work(c, structuredClone(draft));

export interface Amendment {
	answers?: Record<string, Answer>;
	/** By key: each die, or for one that Aces its total. */
	dice?: Record<string, number[]>;
	cards?: Record<string, Card>;
	/** Which modifiers count, of those shown. */
	mods?: Record<string, boolean>;
	other?: { value: number; reason: string };
	/** Whose Benny rolls it again. */
	benny?: string;
}

export function amendDraft(
	c: Community,
	draft: CommunityDraft,
	a: Amendment,
	chance: CommunityChance
): CommunityDraft {
	const was = outcomeOfDraft(c, draft);
	const next = structuredClone(draft);
	Object.assign(next.answers, a.answers);
	if (a.other) next.other = a.other;
	for (const m of was.mods)
		if (a.mods && m.id in a.mods && a.mods[m.id] !== m.on)
			next.flipped = next.flipped.includes(m.id)
				? next.flipped.filter((x) => x !== m.id)
				: [...next.flipped, m.id];
	for (const shown of was.dice) {
		const typed = a.dice?.[shown.key];
		if (!typed) continue;
		const thrown = throwTyped(shown, typed);
		const again = /^again:(\d+)$/.exec(shown.key);
		if (again) next.again[Number(again[1])]!.thrown = thrown;
		else next.dice[shown.key] = thrown;
	}
	for (const { key } of was.cards) if (a.cards?.[key]) next.cards[key] = a.cards[key];
	if (a.benny !== undefined) {
		if (!was.benny) throw new CommunityError('Bennies are for the trade roll.');
		const by = a.benny.trim();
		if (!by) throw new CommunityError('Say whose Benny it is.');
		const sides = dieNow(c, 'economy');
		next.again.push({ by, thrown: { sides, faces: dieRoll(sides, chance.die) } });
	}
	return fill(c, next, chance);
}

function throwTyped(shown: ShownDice, typed: number[]): Thrown {
	const { sides } = shown;
	if (shown.aces) {
		if (typed.length !== 1) throw new CommunityError('Type what the die came to, Aces and all.');
		try {
			return { sides, faces: dieRoll(sides, () => 1, typed[0]), typed: true };
		} catch (err) {
			if (err instanceof FightError) throw new CommunityError(err.message);
			throw err;
		}
	}
	if (
		typed.length !== shown.faces.length ||
		typed.some((n) => !Number.isInteger(n) || n < 1 || n > sides)
	)
		throw new CommunityError(
			`${shown.label}: type ${some(shown.faces.length, 'number')} from 1 to ${sides}.`
		);
	return { sides, faces: typed, typed: true };
}

/** The step a finished draft becomes. */
export function acceptDraft(
	c: Community,
	draft: CommunityDraft,
	words: { note?: string; gmNote?: string } = {}
): CommunityStep {
	const o = outcomeOfDraft(c, draft);
	if (o.open.length) throw new CommunityError(`Still to answer: ${o.open.join('; ')}.`);
	return {
		kind: draft.kind,
		title: o.title,
		lines: o.lines,
		changes: o.changes,
		...(words.note?.trim() ? { note: words.note.trim() } : {}),
		...(words.gmNote?.trim() ? { gmNote: words.gmNote.trim() } : {})
	};
}
