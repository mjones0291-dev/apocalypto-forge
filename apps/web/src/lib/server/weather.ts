import { randomInt } from 'node:crypto';
import {
	addDays,
	BAND_RULES,
	BANDS,
	cardText,
	CONDITION_RULES,
	CONDITIONS,
	dayText,
	DECK,
	iceOn,
	isDate,
	isJoker,
	readCard,
	readWeather,
	seasonOf,
	weatherLines,
	type Band,
	type Card,
	type WeatherCondition,
	type Ice,
	type Weather
} from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { getCalendar, read, type Calendar } from './calendar.ts';
import { CharacterError, gmOnly } from './characters.ts';
import { transaction, type Db } from './db.ts';
import { heldByRoll, record, rollOn, weatherDays, weatherOn, type Change } from './history.ts';

/**
 * The weather, day by day, drawn or set by the GM. Days may be drawn ahead: players get a day's
 * weather, from `seenWeather` alone, once the clock has come to that day, and never that a
 * blizzard has days to run. An unnatural blizzard is kept from them until the GM shows it, since it
 * comes without warning; what it does is then theirs to read, though not what it is called.
 */
export interface Luck {
	card: () => Card;
	die: (sides: number) => number;
}
const chance: Luck = {
	card: () => DECK[randomInt(DECK.length)]!,
	die: (sides) => randomInt(1, sides + 1)
};
/** As many as are drawn at once. */
export const MOST_DAYS = 62;

function running(db: Db, user: SessionUser): Calendar {
	gmOnly(user);
	const c = read(db);
	if (!c) throw new CharacterError(409, 'Set the date first.');
	return c;
}
const day = (date: string): string => {
	if (!isDate(date)) throw new CharacterError(400, 'Give a date from 1900 to 2199.');
	return date;
};

/** The days as they will be: changes gather here, and are saved as one step. */
class Plan {
	private readonly next = new Map<string, Weather | null>();
	private readonly db: Db;
	constructor(db: Db) {
		this.db = db;
	}
	at(date: string): Weather | undefined {
		const planned = this.next.get(date);
		return planned === undefined ? weatherOn(this.db, date) : (planned ?? undefined);
	}
	/** Take a day's weather away. A blizzard of several days ends there: its later days go too. */
	clear(date: string): void {
		const run = this.at(date)?.run;
		this.next.set(date, null);
		if (!run) return;
		for (let i = 0; i < run.of; i++) {
			const d = addDays(run.start, i);
			const w = this.at(d);
			if (w?.run?.start !== run.start) continue;
			if (d > date) this.next.set(d, null);
			else {
				const of = days(run.start, date);
				this.next.set(d, { ...w, run: { start: run.start, of } });
			}
		}
	}
	/** The GM chose it: no card for it, nor for the storm it is part of. */
	private byHand(date: string): boolean {
		const w = this.at(date);
		return Boolean(w && !w.card && !(w.run && this.at(w.run.start)?.card));
	}
	/**
	 * How much of a Joker's storm there is room for: before a day set by hand, one with a roll, or a
	 * season where a Joker is another storm. So no blizzard of late May freezes the first of June.
	 */
	room(date: string, card: Card, of: number): number {
		const kind = (d: string) => readWeather(card, seasonOf(d)).condition;
		for (let i = 1; i < of; i++) {
			const d = addDays(date, i);
			if (this.byHand(d) || rollOn(this.db, d) || kind(d) !== kind(date)) return i;
		}
		return of;
	}
	put(date: string, w: Weather, of = 1): void {
		for (let i = 0; i < of; i++) {
			const d = addDays(date, i);
			if (!isDate(d)) break;
			this.clear(d);
			const { card, ...rest } = w;
			this.next.set(d, {
				...rest,
				...(i === 0 && card ? { card } : {}),
				...(of > 1 ? { run: { start: date, of } } : {})
			});
		}
	}
	/** What a card brings. Only a Joker asks how long it lasts. */
	draw(date: string, card: Card, lasts: () => number): void {
		const kind = readWeather(card, seasonOf(date));
		this.put(
			date,
			{ ...kind, card, held: kind.condition === 'unnatural' },
			isJoker(card) ? this.room(date, card, lasts()) : 1
		);
	}
	change(date: string, w: Weather): void {
		this.next.set(date, w);
	}
	changes(): Change[] {
		const changes = [...this.next].map(([date, to]) => ({
			key: `weather:${date}` as const,
			from: weatherOn(this.db, date) ?? null,
			to
		}));
		const date = heldByRoll(this.db, changes);
		if (date)
			throw new CharacterError(
				409,
				`The Vigor roll of ${dayText(date)} was made on its weather. Delete the roll first.`
			);
		return changes;
	}
}
/** Days from one to another, the first counted and the last not. */
const days = (from: string, to: string) => {
	let n = 0;
	for (let d = from; d < to; d = addDays(d, 1)) n++;
	return n;
};

export interface DrawAsk {
	/** Draw for every day from the first to this one that has no weather yet. */
	through?: string;
	/** A card drawn at the table, as typed. */
	card?: string;
	/** How long a Joker's blizzard lasts, if it was rolled at the table. */
	days?: number;
}

/** Draw for a day, in place of what it has; or for a stretch of days that have none. */
export function drawWeather(
	db: Db,
	user: SessionUser,
	date: string,
	ask: DrawAsk = {},
	luck = chance
): void {
	running(db, user);
	day(date);
	const typed = ask.card?.trim() ? readCard(ask.card) : undefined;
	if (ask.card?.trim() && !typed)
		throw new CharacterError(400, 'Type the card as “6 of diamonds”, “QS” or “red joker”.');
	const last = ask.through ? day(ask.through) : date;
	if (last < date) throw new CharacterError(400, 'The last day comes before the first.');
	if (last > addDays(date, MOST_DAYS - 1))
		throw new CharacterError(400, `Draw for ${MOST_DAYS} days or fewer at once.`);
	if (ask.days !== undefined && !(Number.isInteger(ask.days) && ask.days >= 1 && ask.days <= 3))
		throw new CharacterError(400, 'A Joker lasts 1 to 3 days.');

	transaction(db, () => {
		const plan = new Plan(db);
		const drawn: Card[] = [];
		for (let d = date; d <= last; d = addDays(d, 1)) {
			if (ask.through && plan.at(d)) continue;
			const card = typed ?? luck.card();
			drawn.push(card);
			plan.draw(d, card, () => ask.days ?? luck.die(3));
		}
		if (!drawn.length)
			throw new CharacterError(400, 'Every one of those days has its weather already.');
		record(
			db,
			user,
			ask.through && last > date
				? `Weather drawn from ${dayText(date)} to ${dayText(last)}`
				: `Weather drawn for ${dayText(date)}: ${cardText(drawn[0]!)}`,
			plan.changes()
		);
	});
}

/** A card for each of these days that has no weather yet, for the passing of time to record. */
export function drawFor(
	db: Db,
	dates: string[],
	luck = chance
): { changes: Change[]; lines: string[] } {
	const plan = new Plan(db);
	const lines: string[] = [];
	for (const date of dates) {
		if (plan.at(date)) continue;
		const card = luck.card();
		plan.draw(date, card, () => luck.die(3));
		const w = plan.at(date)!;
		lines.push(
			`${dayText(date)}: ${CONDITION_RULES[w.condition].name}, ${BAND_RULES[w.band].name.toLowerCase()}` +
				` (${cardText(card)}${w.run ? `, ${w.run.of} days` : ''})`
		);
	}
	return { changes: plan.changes(), lines };
}

/** The GM says what the weather is. */
export function setWeather(
	db: Db,
	user: SessionUser,
	date: string,
	ask: { band: string; condition: string; days?: number }
): void {
	running(db, user);
	day(date);
	const band = BANDS.find((b) => b === ask.band);
	const condition = CONDITIONS.find((c) => c === ask.condition);
	if (!band || !condition) throw new CharacterError(400, 'Choose how cold it is, and the rest.');
	const of = ask.days ?? 1;
	if (!Number.isInteger(of) || of < 1 || of > MOST_DAYS)
		throw new CharacterError(400, `Give a number of days from 1 to ${MOST_DAYS}.`);
	transaction(db, () => {
		const plan = new Plan(db);
		plan.put(date, { band, condition, held: condition === 'unnatural' }, of);
		record(db, user, `Weather set for ${dayText(date)}`, plan.changes());
	});
}

const none = (date: string) => new CharacterError(404, `${dayText(date)} has no weather.`);
export function removeWeather(db: Db, user: SessionUser, date: string): void {
	running(db, user);
	day(date);
	transaction(db, () => {
		const plan = new Plan(db);
		if (!plan.at(date)) throw none(date);
		plan.clear(date);
		record(db, user, `Weather deleted for ${dayText(date)}`, plan.changes());
	});
}
/** Keep a day's weather from players, or show it. All the days of a blizzard go together. */
export function holdWeather(db: Db, user: SessionUser, date: string, held: boolean): void {
	running(db, user);
	day(date);
	transaction(db, () => {
		const plan = new Plan(db);
		const w = plan.at(date);
		if (!w) throw none(date);
		const all = w.run
			? Array.from({ length: w.run.of }, (_, i) => addDays(w.run!.start, i))
			: [date];
		for (const d of all) {
			const x = plan.at(d);
			if (x && x.run?.start === w.run?.start) plan.change(d, { ...x, held });
		}
		const what = held ? 'kept from players' : 'shown to players';
		record(db, user, `Weather of ${dayText(date)} ${what}`, plan.changes());
	});
}

// ---- what pages show -----------------------------------------------------------------------

/** What players have of a day's weather, and the GM too. */
export interface SeenWeather {
	name: string;
	band: string;
	range: string;
	lines: string[];
	/** Whether the moon can be seen, where the rules say. */
	moon?: boolean;
}
export interface DayWeather extends SeenWeather {
	kind: { band: Band; condition: WeatherCondition };
	card?: string;
	run?: { day: number; of: number };
	held: boolean;
	/** Players have it: the calendar is open, the day has come, and it is not kept back. */
	seen: boolean;
	/** From April to October, only while there is some. */
	ice?: Ice;
	/** Where the GM's part of the rules has more: this repository is public, so not what it says. */
	gmNote?: string;
}

/** Built field by field: nothing of the card, or of what is still to come. */
function seenOf(w: Weather): SeenWeather {
	const { name, moon } = CONDITION_RULES[w.condition];
	return {
		// Whoever stands in it sees a blizzard, and has to find out what kind it is.
		name: w.condition === 'unnatural' ? 'Blizzard' : name,
		band: BAND_RULES[w.band].name,
		range: BAND_RULES[w.band].range,
		lines: weatherLines(w),
		...(moon === undefined ? {} : { moon })
	};
}
const EXCEPTIONS: readonly WeatherCondition[] = ['wind', 'blizzard', 'gale'];
const reached = (c: Calendar, date: string, w: Weather) => c.shared && date <= c.date && !w.held;

export function seenWeather(
	db: Db,
	player: SessionUser,
	from: string,
	to: string
): Map<string, SeenWeather> {
	const calendar = getCalendar(db, { ...player, role: 'player' });
	if (!calendar) return new Map();
	return new Map(
		[...weatherDays(db, from, to)]
			.filter(([date, w]) => reached(calendar, date, w))
			.map(([date, w]) => [date, seenOf(w)])
	);
}
export function listWeather(
	db: Db,
	user: SessionUser,
	from: string,
	to: string
): Map<string, DayWeather> {
	gmOnly(user);
	const calendar = getCalendar(db, user);
	// Ice remembers further back than the days asked for.
	const all = weatherDays(db, addDays(from, -60), to);
	const iceFor = (date: string): { ice?: Ice } => {
		const ice = iceOn(date, (d) => all.get(d)?.band);
		const winter = ['winter', 'edge'].includes(seasonOf(date));
		return ice && (ice.days || winter) ? { ice } : {};
	};
	return new Map(
		[...all]
			.filter(([date]) => date >= from)
			.map(([date, w]) => [
				date,
				{
					...seenOf(w),
					name: CONDITION_RULES[w.condition].name,
					kind: { band: w.band, condition: w.condition },
					...(w.card ? { card: cardText(w.card) } : {}),
					...(w.run ? { run: { day: days(w.run.start, date) + 1, of: w.run.of } } : {}),
					held: w.held,
					seen: Boolean(calendar && reached(calendar, date, w)),
					...iceFor(date),
					...(EXCEPTIONS.includes(w.condition)
						? { gmNote: 'Some drones are exceptions: Rules Reference, Section 22.' }
						: {})
				}
			])
	);
}
