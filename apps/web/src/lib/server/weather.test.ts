import { addDays, isJoker, type Card } from '@sw-char/engine';
import { describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import {
	getCalendar,
	moveClock,
	openCalendar,
	removeCalendar,
	saveCalendar,
	setClock,
	SUGGESTED
} from './calendar.ts';
import {
	blankCharacter,
	CharacterError,
	createCharacter,
	removeCharacter,
	unremoveCharacter
} from './characters.ts';
import { acceptDay, deleteDayRoll, rerollDay, rollDay, showRoll, whoRolls } from './day-roll.ts';
import { migrate, openDb, schemaVersion, type Db } from './db.ts';
import { actInFight, createFight, getFight } from './fights.ts';
import { createGroup, setMember } from './groups.ts';
import { atHand, clearHistory, history, redoStep, rollOn, undoStep } from './history.ts';
import { changeCondition, conditionOf, savedState } from './play.ts';
import { veteran } from './veterans.ts';
import {
	drawWeather,
	holdWeather,
	listWeather,
	removeWeather,
	seenWeather,
	setWeather,
	type Luck
} from './weather.ts';

const user = (id: string, role: 'gm' | 'player'): SessionUser => ({
	id,
	username: id,
	displayName: id,
	role
});
const gm = user('gm', 'gm');
const will = user('will', 'player');

function open(upTo?: number): Db {
	const db = openDb(':memory:', upTo);
	const add = db.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will]) add.run(u.id, u.username, u.displayName, u.role);
	return db;
}
function running(date = '2046-11-05'): Db {
	const db = open();
	saveCalendar(db, gm, { ...SUGGESTED, date, time: '08:00', shared: true });
	return db;
}
/** These cards, and then these dice. */
const luck = (cards: Card[], dice: number[] = []): Luck => ({
	card: () => cards.shift()!,
	die: () => dice.shift()!
});
const thrown =
	(...dice: number[]) =>
	() =>
		dice.shift()!;
const status = (work: () => unknown): number | undefined => {
	try {
		work();
	} catch (err) {
		if (err instanceof CharacterError) return err.status;
		throw err;
	}
	return undefined;
};
/** Everything the history answers for, and how every character stands. */
const all = (db: Db) =>
	JSON.stringify([
		db.prepare("SELECT value FROM settings WHERE key = 'calendar'").all(),
		db.prepare('SELECT * FROM calendar_days ORDER BY date').all(),
		db.prepare('SELECT character_id, state FROM character_state ORDER BY character_id').all()
	]);
const weather = (db: Db, from: string, to = from) =>
	Object.fromEntries(
		[...listWeather(db, gm, from, to)].map(([d, w]) => [
			d.slice(5),
			`${w.kind.band} ${w.kind.condition}${w.run ? ` ${w.run.day}/${w.run.of}` : ''}`
		])
	);
const DAY = '2046-11-05';

describe('migration 18', () => {
	it('adds the weather to an older database and leaves its calendar and log as they were', () => {
		const db = open(17);
		const saved = JSON.stringify({ ...SUGGESTED, shared: true });
		db.prepare("INSERT INTO settings (key, value) VALUES ('calendar', ?)").run(saved);
		db.prepare(
			"INSERT INTO log_entries (id, date, title, created_at, updated_at) VALUES ('a', '2046-10-29', 'Council', 0, 0)"
		).run();
		migrate(db);
		expect(db.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: schemaVersion });
		expect(getCalendar(db, gm)).toEqual({ ...SUGGESTED, shared: true });
		expect(db.prepare('SELECT title FROM log_entries').get()).toMatchObject({ title: 'Council' });
		// A calendar begun before there was a history can be moved, and the move undone.
		moveClock(db, gm, '2046-10-29 08:00', 'day');
		undoStep(db, gm, atHand(db, gm).undo!.id);
		expect(db.prepare("SELECT value FROM settings WHERE key = 'calendar'").get()).toMatchObject({
			value: saved
		});
	});
});

describe('drawing the weather', () => {
	it('reads the same card by its month, with nothing for the GM to choose', () => {
		const db = running();
		for (const d of ['2046-07-05', '2046-10-29', DAY, '2046-12-05'])
			drawWeather(db, gm, d, {}, luck(['6D']));
		expect(weather(db, '2046-01-01', '2046-12-31')).toEqual({
			'07-05': 'cool rain',
			'10-29': 'mild rain',
			'11-05': 'cold snow',
			'12-05': 'hard snow'
		});
	});
	it('reads each day on its own table where a stretch crosses into another season', () => {
		const db = running();
		const six: Card[] = ['6S', '6S', '6S', '6S'];
		drawWeather(db, gm, '2046-10-30', { through: '2046-11-02' }, luck(six));
		expect(weather(db, '2046-10-30', '2046-11-02')).toEqual({
			'10-30': 'mild clear',
			'10-31': 'mild clear',
			'11-01': 'cold clear',
			'11-02': 'cold clear'
		});
	});
	it('has a summer Joker rain for its days, with nothing to keep from players', () => {
		const db = running('2046-07-06');
		drawWeather(db, gm, '2046-07-05', {}, luck(['RJ'], [3]));
		expect(weather(db, '2046-07-04', '2046-07-08')).toEqual({
			'07-05': 'mild soaking 1/3',
			'07-06': 'mild soaking 2/3',
			'07-07': 'mild soaking 3/3'
		});
		const seen = seenWeather(db, will, '2046-07-01', '2046-07-31');
		expect([...seen].map(([d, w]) => `${d} ${w.name}`)).toEqual([
			'2046-07-05 Cold, soaking rain',
			'2046-07-06 Cold, soaking rain'
		]);
	});
	it('ends a blizzard of May with the month, and the rain of August with that', () => {
		const db = running();
		drawWeather(db, gm, '2046-05-30', { card: 'black joker', days: 3 });
		drawWeather(db, gm, '2046-08-31', { card: 'red joker', days: 3 });
		expect(weather(db, '2046-05-01', '2046-09-30')).toEqual({
			'05-30': 'bitter unnatural 1/2',
			'05-31': 'bitter unnatural 2/2',
			'08-31': 'mild soaking'
		});
	});
	it('never freezes in a whole drawn summer', () => {
		const db = running();
		drawWeather(db, gm, '2046-05-25', { through: '2046-07-20' });
		drawWeather(db, gm, '2046-07-21', { through: '2046-08-31' });
		const bands = [...listWeather(db, gm, '2046-06-01', '2046-08-31').values()].map(
			(w) => w.kind.band
		);
		expect(bands).toHaveLength(92);
		expect(bands.filter((b) => !['mild', 'cool', 'warm'].includes(b))).toEqual([]);
	});
	it('leaves days drawn before the seasons had tables as they were', () => {
		const db = running();
		const old = { band: 'cold', condition: 'snow', card: '6D', held: false };
		db.prepare('INSERT INTO calendar_days (date, weather) VALUES (?, ?)').run(
			'2046-10-29',
			JSON.stringify(old)
		);
		expect(weather(db, '2046-10-29')).toEqual({ '10-29': 'cold snow' });
	});
	it('speaks of river ice from November to March, and otherwise only where there is some', () => {
		const db = running();
		drawWeather(db, gm, '2046-07-05', {}, luck(['6S']));
		drawWeather(db, gm, '2046-10-29', {}, luck(['JS']));
		drawWeather(db, gm, DAY, {}, luck(['9S']));
		const ice = (d: string) => listWeather(db, gm, d, d).get(d)!.ice?.days;
		expect(['2046-07-05', '2046-10-29', DAY].map(ice)).toEqual([undefined, 1, 0]);
	});
	it('counts on a hot day what resists heat, and neither the kit nor the cold', () => {
		const db = running('2046-07-05');
		const ids = ['Cold', 'Heat'].map((text) =>
			createCharacter(db, gm, {
				...blankCharacter('npc'),
				name: text,
				abilities: [{ id: 'environmental-resistance', text }]
			})
		);
		const group = createGroup(db, gm, 'Hardy');
		for (const id of ids) setMember(db, gm, group, id, 1);
		const own = (band: 'cold' | 'cool' | 'hot') =>
			whoRolls(db, gm, group, band).map((w) => /resists \w+/.exec(w.own)?.[0] ?? '');
		expect(own('cold')).toEqual(['resists cold', '']);
		expect(own('cool')).toEqual(['', '']);
		expect(own('hot')).toEqual(['', 'resists heat']);
		setWeather(db, gm, '2046-07-05', { band: 'hot', condition: 'rain' });
		const people = [{ id: ids[1]!, kit: true }];
		rollDay(db, gm, '2046-07-05', { wet: 'damp', rations: 'full', fought: false, people });
		expect(showRoll(db, gm, '2046-07-05')!.people[0]!.mods).toBe('−2 hot, +4 resists heat');
	});
	it('takes a card drawn at the table, and refuses what is not one', () => {
		const db = running();
		drawWeather(db, gm, DAY, { card: 'queen of diamonds' });
		expect(weather(db, DAY)).toEqual({ '11-05': 'cold blizzard' });
		expect(status(() => drawWeather(db, gm, DAY, { card: 'eleven of hats' }))).toBe(400);
		expect(status(() => drawWeather(db, gm, '2046-02-30'))).toBe(400);
	});
	it('lets a Joker run its days, drawing nothing for them', () => {
		const db = running();
		drawWeather(db, gm, DAY, { through: '2046-11-09' }, luck(['8S', 'RJ', '9H'], [3]));
		expect(weather(db, DAY, '2046-11-10')).toEqual({
			'11-05': 'mild clear',
			'11-06': 'bitter unnatural 1/3',
			'11-07': 'bitter unnatural 2/3',
			'11-08': 'bitter unnatural 3/3',
			'11-09': 'mild overcast'
		});
	});
	it('fills only the days that have none, as one step', () => {
		const db = running();
		setWeather(db, gm, '2046-11-06', { band: 'bitter', condition: 'snap' });
		const before = all(db);
		drawWeather(db, gm, DAY, { through: '2046-11-07' }, luck(['8S', '9H']));
		expect(weather(db, DAY, '2046-11-07')).toEqual({
			'11-05': 'mild clear',
			'11-06': 'bitter snap',
			'11-07': 'mild overcast'
		});
		expect(status(() => drawWeather(db, gm, DAY, { through: '2046-11-07' }))).toBe(400);
		undoStep(db, gm, atHand(db, gm).undo!.id);
		expect(all(db)).toBe(before);
	});
	it('ends a blizzard where a day of it is deleted or drawn again', () => {
		const db = running();
		drawWeather(db, gm, DAY, {}, luck(['BJ'], [3]));
		removeWeather(db, gm, '2046-11-07');
		expect(weather(db, DAY, '2046-11-08')).toEqual({
			'11-05': 'bitter unnatural 1/2',
			'11-06': 'bitter unnatural 2/2'
		});
		drawWeather(db, gm, DAY, {}, luck(['8S']));
		expect(weather(db, DAY, '2046-11-08')).toEqual({ '11-05': 'mild clear' });
	});
	it('is for the GM alone, and needs a calendar', () => {
		const db = running();
		drawWeather(db, gm, DAY, {}, luck(['8S']));
		const before = all(db);
		for (const work of [
			() => drawWeather(db, will, DAY),
			() => setWeather(db, will, DAY, { band: 'mild', condition: 'clear' }),
			() => removeWeather(db, will, DAY),
			() => holdWeather(db, will, DAY, true),
			() => listWeather(db, will, DAY, DAY),
			() => rollDay(db, will, DAY, { wet: 'dry', rations: 'full', fought: false, people: [] }),
			() => history(db, will),
			() => undoStep(db, will, 1),
			() => redoStep(db, will, 1),
			() => clearHistory(db, will),
			() => removeCalendar(db, will)
		])
			expect(status(work)).toBe(403);
		expect(all(db)).toBe(before);
		expect(status(() => drawWeather(open(), gm, DAY))).toBe(409);
	});
});

describe('what players see of the weather', () => {
	it('is today and before, while the calendar is open, and never the card or what is to come', () => {
		const db = running();
		drawWeather(db, gm, '2046-11-04', { through: '2046-11-06' }, luck(['6D', 'QS', 'KC']));
		const seen = () => [...seenWeather(db, will, '2046-01-01', '2047-12-31').keys()];
		expect(seen()).toEqual(['2046-11-04', '2046-11-05']);
		expect(seenWeather(db, will, DAY, DAY).get(DAY)).toEqual({
			name: 'Killing cold snap',
			band: 'Bitter',
			range: 'below −8°F',
			lines: [
				"The day's Vigor roll: −4 for the weather.",
				'Small drones cannot fly (Size −2 or smaller, about 25 lb or less).'
			],
			moon: true
		});
		openCalendar(db, gm, false);
		expect(seen()).toEqual([]);
	});
	it('grounds small drones in driving wind, and leaves the exceptions to the GM', () => {
		const db = running();
		drawWeather(db, gm, DAY, {}, luck(['6C']));
		const small = 'Small drones cannot fly (Size −2 or smaller, about 25 lb or less).';
		const seen = seenWeather(db, will, DAY, DAY).get(DAY)!;
		expect(seen.lines).toContain(small);
		expect(JSON.stringify(seen)).not.toMatch(/exception|Section 22/);
		const mine = listWeather(db, gm, DAY, DAY).get(DAY)!;
		expect(mine.lines).toContain(small);
		expect(mine.gmNote).toContain('Section 22');
	});
	it('has no Joker until the GM shows it, and never says what it is or how long it lasts', () => {
		const db = running('2046-11-06');
		drawWeather(db, gm, DAY, {}, luck(['RJ'], [3]));
		const seen = () => seenWeather(db, will, '2046-01-01', '2047-12-31');
		expect(seen().size).toBe(0);
		holdWeather(db, gm, '2046-11-06', false);
		expect([...seen().keys()]).toEqual(['2046-11-05', '2046-11-06']);
		const text = JSON.stringify([...seen()]);
		expect(text).toContain('Blizzard');
		expect(text).not.toMatch(/unnatural|joker|run|held|ice|"of"|card/i);
	});
});

describe('undoing and doing again', () => {
	it('takes back every kind of step, one after another, and does them all again exactly', () => {
		const db = open();
		const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
		const ask = { wet: 'damp', rations: 'short', fought: true, people: [{ id: don, kit: false }] };
		const acts: (() => void)[] = [
			() => saveCalendar(db, gm, { ...SUGGESTED, date: DAY }),
			() => openCalendar(db, gm, true),
			() => moveClock(db, gm, `${DAY} 08:00`, 'sunset'),
			() => setClock(db, gm, `${DAY} 17:03`, { date: '2046-11-06', time: '06:00' }),
			() =>
				saveCalendar(db, gm, {
					...getCalendar(db, gm)!,
					station: { ...SUGGESTED.station, lat: 40 }
				}),
			() =>
				drawWeather(db, gm, DAY, { through: '2046-11-09' }, luck(['2S', 'BJ', 'AD', 'KC'], [2])),
			() => holdWeather(db, gm, '2046-11-06', false),
			() => setWeather(db, gm, '2046-11-07', { band: 'hard', condition: 'clear' }),
			() => removeWeather(db, gm, '2046-11-09'),
			() => rollDay(db, gm, DAY, ask, thrown(1, 2)),
			() => rerollDay(db, gm, DAY, don, undefined, thrown(2, 1)),
			() => acceptDay(db, gm, DAY),
			() => deleteDayRoll(db, gm, DAY),
			() => removeCalendar(db, gm)
		];
		const was = [all(db)];
		for (const act of acts) {
			act();
			was.push(all(db));
			// Each of them changed something.
			expect(was.at(-1)).not.toBe(was.at(-2));
		}
		expect(history(db, gm)).toHaveLength(acts.length);
		for (let i = acts.length - 1; i >= 0; i--) {
			undoStep(db, gm, atHand(db, gm).undo!.id);
			expect(all(db), `undoing ${i}`).toBe(was[i]);
		}
		expect(atHand(db, gm).undo).toBeUndefined();
		for (let i = 1; i <= acts.length; i++) {
			redoStep(db, gm, atHand(db, gm).redo!.id);
			expect(all(db), `doing ${i} again`).toBe(was[i]);
		}
		expect(atHand(db, gm).redo).toBeUndefined();
	});
	it('comes back from any tangle of steps, undone and done again in any order', () => {
		const db = running('2046-12-01');
		let seed = 7;
		const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
		const start = all(db);
		const first = history(db, gm)[0]!.id;
		const at = () => addDays('2046-12-01', next(8));
		const cards: Card[] = ['RJ', '2S', '9H', 'KC', '6D', 'AS', 'BJ'];
		const chance: Luck = { card: () => cards[next(7)]!, die: (n) => next(n) + 1 };
		for (let i = 0; i < 400; i++) {
			const steps = history(db, gm).filter((s) => s.can && s.id !== first);
			status(() => {
				const way = next(6);
				if (way === 0) drawWeather(db, gm, at(), {}, chance);
				else if (way === 1) removeWeather(db, gm, at());
				else if (way === 2) holdWeather(db, gm, at(), next(2) === 0);
				else if (steps.length) {
					const s = steps[next(steps.length)]!;
					(s.undone ? redoStep : undoStep)(db, gm, s.id);
				}
			});
		}
		// What is offered first can always be undone.
		for (let n = 0; n < 1000; n++) {
			const last = history(db, gm).find((s) => !s.undone)!;
			if (last.id === first) break;
			expect(last.can).toBe(true);
			undoStep(db, gm, last.id);
		}
		expect(all(db)).toBe(start);
	});
	it('undoes an older step where nothing since has touched the same thing', () => {
		const db = running();
		drawWeather(db, gm, DAY, {}, luck(['8S']));
		const draw = atHand(db, gm).undo!.id;
		moveClock(db, gm, `${DAY} 08:00`, 'day');
		removeWeather(db, gm, DAY);
		const last = atHand(db, gm).undo!.id;
		expect(status(() => undoStep(db, gm, draw))).toBe(409);
		undoStep(db, gm, last);
		undoStep(db, gm, draw);
		expect(getCalendar(db, gm)).toMatchObject({ date: '2046-11-06' });
		expect(weather(db, DAY)).toEqual({});
		// A second click on the same button does nothing more.
		expect(status(() => undoStep(db, gm, draw))).toBe(409);
	});
	it('forgets the steps when the GM empties the history, and keeps what they made', () => {
		const db = running();
		drawWeather(db, gm, DAY, {}, luck(['8S']));
		const before = all(db);
		clearHistory(db, gm);
		expect(history(db, gm)).toEqual([]);
		expect(atHand(db, gm)).toEqual({});
		expect(all(db)).toBe(before);
	});
});

describe("the day's Vigor roll", () => {
	/** Vigor d10 for Don; the cold is the day's. */
	function party() {
		const db = running();
		const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
		const waylon = createCharacter(db, will, veteran('waylon-hamrick')!.doc, {
			veteran: 'waylon-hamrick'
		});
		drawWeather(db, gm, DAY, {}, luck(['JS']));
		const roll = (ids: string[], ...dice: number[]) =>
			rollDay(
				db,
				gm,
				DAY,
				{
					wet: 'damp',
					rations: 'full',
					fought: false,
					people: ids.map((id) => ({ id, kit: true }))
				},
				thrown(...dice)
			);
		const fatigue = (id: string) => conditionOf(db, gm, id)!.state.fatigue;
		return { db, don, waylon, roll, fatigue };
	}
	it('waits for the GM, and then gives Fatigue for each failure', () => {
		const { db, don, waylon, roll, fatigue } = party();
		roll([don, waylon], 2, 3, 9, 1);
		const shown = showRoll(db, gm, DAY)!;
		expect(shown).toMatchObject({ accepted: false, terms: 'damp, full rations' });
		expect(shown.people[0]).toMatchObject({
			mods: '−4 bitter, +2 cold-weather kit, −2 damp',
			total: -1,
			failed: true
		});
		expect(shown.people[1]).toMatchObject({ total: 5, failed: false });
		expect([fatigue(don), fatigue(waylon)]).toEqual([0, 0]);
		acceptDay(db, gm, DAY);
		expect([fatigue(don), fatigue(waylon)]).toEqual([1, 0]);
		expect(status(() => acceptDay(db, gm, DAY))).toBe(409);
		expect(status(() => roll([don], 2, 3))).toBe(409);
	});
	it('takes back only the level it gave, whatever has happened since', () => {
		const { db, don, roll, fatigue } = party();
		roll([don], 2, 3);
		acceptDay(db, gm, DAY);
		changeCondition(db, gm, don, { fatigue: 2, wounds: 1, bennies: 1 });
		deleteDayRoll(db, gm, DAY);
		expect(conditionOf(db, gm, don)!.state).toMatchObject({ fatigue: 1, wounds: 1, bennies: 1 });
		undoStep(db, gm, atHand(db, gm).undo!.id);
		expect(fatigue(don)).toBe(2);
	});
	it('Incapacitates on the third level, and raises them again when that is undone', () => {
		const { db, don, roll } = party();
		changeCondition(db, gm, don, { fatigue: 2 });
		const before = savedState(db, don);
		roll([don], 3, 2);
		expect(showRoll(db, gm, DAY)!.people[0]!.mods).toContain('−2 Fatigue');
		acceptDay(db, gm, DAY);
		expect(conditionOf(db, gm, don)!.state).toMatchObject({ fatigue: 3, incapacitated: true });
		undoStep(db, gm, atHand(db, gm).undo!.id);
		expect(savedState(db, don)).toBe(before);
	});
	it('changes nobody whose fight keeps their Fatigue, and then changes nobody at all', () => {
		const { db, don, waylon, roll, fatigue } = party();
		roll([don, waylon], 2, 3, 2, 3);
		const foe = createCharacter(db, gm, { ...blankCharacter('npc'), name: 'Foe' });
		const fight = createFight(db, gm, 'Ford', [
			{ characterId: waylon, count: 1, side: 'heroes' },
			{ characterId: foe, count: 1, side: 'foes' }
		]);
		expect(whoRolls(db, gm, undefined, 'cold').find((w) => w.id === waylon)!.out).toBe(
			'in a fight'
		);
		const trace = () =>
			['calendar_steps', 'calendar_fatigue', 'character_state'].map((table) =>
				db.prepare(`SELECT * FROM ${table}`).all()
			);
		const before = trace();
		expect(status(() => acceptDay(db, gm, DAY))).toBe(409);
		expect(trace()).toEqual(before);
		expect(fatigue(don)).toBe(0);
		expect(rollOn(db, DAY)!.accepted).toBe(false);
		actInFight(db, gm, fight, getFight(db, gm, fight).revision, { type: 'end' });
		acceptDay(db, gm, DAY);
		expect([fatigue(don), fatigue(waylon)]).toEqual([1, 1]);
	});
	it('can be deleted after someone in it has left the roster', () => {
		const { db, don, waylon, roll, fatigue } = party();
		roll([don, waylon], 2, 3, 2, 3);
		acceptDay(db, gm, DAY);
		removeCharacter(db, gm, don);
		deleteDayRoll(db, gm, DAY);
		expect(fatigue(waylon)).toBe(0);
		expect(showRoll(db, gm, DAY)).toBeUndefined();
	});
	it('needs the weather, somebody, and dice that can be', () => {
		const { db, don } = party();
		const ask = { wet: 'dry', rations: 'full', fought: false, people: [{ id: don, kit: true }] };
		expect(status(() => rollDay(db, gm, '2046-11-08', ask))).toBe(409);
		expect(status(() => rollDay(db, gm, DAY, { ...ask, people: [] }))).toBe(400);
		expect(status(() => rollDay(db, gm, DAY, { ...ask, wet: 'toString' }))).toBe(400);
		const typed = (n: number) => [{ id: don, kit: true, typed: { dice: [n], wild: 2 } }];
		expect(status(() => rollDay(db, gm, DAY, { ...ask, people: typed(0) }))).toBe(400);
		rollDay(db, gm, DAY, { ...ask, people: typed(3) });
		expect(showRoll(db, gm, DAY)!.people[0]!.total).toBe(1);
	});
});

describe('Fatigue that has come and gone', () => {
	/** Don fails the roll of each of these days; `rest` is done after each is accepted. */
	function days(rest: boolean) {
		const db = running();
		const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
		const dates = [DAY, '2046-11-06', '2046-11-07'];
		const ids: number[] = [];
		for (const d of dates) {
			drawWeather(db, gm, d, {}, luck(['JS']));
			const people = [{ id: don, kit: true }];
			rollDay(db, gm, d, { wet: 'dry', rations: 'full', fought: false, people }, thrown(2, 3));
			acceptDay(db, gm, d);
			ids.push(atHand(db, gm).undo!.id);
			if (rest) changeCondition(db, gm, don, { fatigue: 0 });
		}
		const state = () => {
			const { fatigue, incapacitated } = conditionOf(db, gm, don)!.state;
			return `${fatigue}${incapacitated ? ' down' : ''}`;
		};
		const last = () => atHand(db, gm).undo!.id;
		return { db, don, ids, state, last };
	}
	it('comes back as it was when the calendar is deleted after a rest, and that is undone', () => {
		const { db, state, last } = days(true);
		const before = all(db);
		expect(state()).toBe('0');
		removeCalendar(db, gm);
		expect(state()).toBe('0');
		undoStep(db, gm, last());
		expect(state()).toBe('0');
		expect(all(db)).toBe(before);
	});
	it('goes with the calendar when nobody rested, and comes back with it', () => {
		const { db, state, last } = days(false);
		const before = all(db);
		expect(state()).toBe('3 down');
		removeCalendar(db, gm);
		expect(state()).toBe('0');
		const id = last();
		undoStep(db, gm, id);
		expect(all(db)).toBe(before);
		redoStep(db, gm, id);
		expect(state()).toBe('0');
	});
	it('does not take a later day for an earlier one that was slept off', () => {
		const { db, don, ids, state } = days(true);
		changeCondition(db, gm, don, { fatigue: 0 });
		drawWeather(db, gm, '2046-11-08', {}, luck(['JS']));
		const people = [{ id: don, kit: true }];
		const ask = { wet: 'dry', rations: 'full', fought: false, people };
		rollDay(db, gm, '2046-11-08', ask, thrown(2, 3));
		acceptDay(db, gm, '2046-11-08');
		expect(state()).toBe('1');
		undoStep(db, gm, ids[0]!);
		expect(state()).toBe('1');
		expect(history(db, gm).find((s) => s.id === ids[0])!.note).toContain('Don Wulf');
		redoStep(db, gm, ids[0]!);
		expect(state()).toBe('1');
		deleteDayRoll(db, gm, '2046-11-06');
		expect(state()).toBe('1');
		deleteDayRoll(db, gm, '2046-11-08');
		expect(state()).toBe('0');
	});
	it('takes off the right level in any order while nobody has rested', () => {
		const { db, ids, state } = days(false);
		undoStep(db, gm, ids[0]!);
		expect(state()).toBe('2');
		undoStep(db, gm, ids[1]!);
		expect(state()).toBe('1');
		undoStep(db, gm, ids[2]!);
		expect(state()).toBe('0');
		for (const id of [ids[2]!, ids[0]!, ids[1]!]) redoStep(db, gm, id);
		expect(state()).toBe('3 down');
	});
	it('is taken back from someone who has left the roster, in case they come back', () => {
		const { db, don, state, last } = days(false);
		removeCharacter(db, gm, don);
		undoStep(db, gm, last());
		unremoveCharacter(db, gm, don);
		expect(state()).toBe('2');
	});
	it('still goes when the history has been emptied', () => {
		const { db, state } = days(false);
		clearHistory(db, gm);
		deleteDayRoll(db, gm, '2046-11-06');
		expect(state()).toBe('2');
	});
});

describe('Fatigue in any tangle of rolls, rests and undoing', () => {
	for (const resting of [false, true])
		it(
			resting
				? 'goes back exactly, step by step, with rests between'
				: 'comes to what the standing rolls gave',
			() => {
				for (let game = 1; game <= 6; game++) {
					const db = running('2046-12-20');
					const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
					let seed = game * 7919;
					const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
					const dates = [0, 1, 2, 3, 4].map((n) => addDays('2046-12-01', n));
					for (const d of dates) drawWeather(db, gm, d, {}, luck(['JS']));
					const base = new Set(history(db, gm).map((s) => s.id));
					const state = () => {
						const { fatigue, incapacitated } = conditionOf(db, gm, don)!.state;
						return [fatigue, incapacitated] as const;
					};
					for (let i = 0; i < 60; i++) {
						const before = { all: all(db), state: state() };
						const top = Math.max(...history(db, gm).map((s) => s.id));
						const date = dates[next(5)]!;
						const steps = history(db, gm).filter((s) => s.can && !base.has(s.id));
						const way = next(resting ? 6 : 5);
						if (way === 5) {
							changeCondition(db, gm, don, { fatigue: 0 });
							continue;
						}
						let done: { id: number; undone: boolean } | undefined;
						const failed = status(() => {
							if (way === 0) {
								const people = [{ id: don, kit: true }];
								const ask = { wet: 'dry', rations: 'full', fought: false, people };
								rollDay(db, gm, date, ask, thrown(2, 3));
							} else if (way === 1) acceptDay(db, gm, date);
							else if (way === 2) deleteDayRoll(db, gm, date);
							else if (steps.length) {
								const s = steps[next(steps.length)]!;
								(s.undone ? redoStep : undoStep)(db, gm, s.id);
								done = { id: s.id, undone: !s.undone };
							}
						});
						if (failed) {
							expect(all(db)).toBe(before.all);
							continue;
						}
						const fresh = history(db, gm).find((s) => s.id > top);
						if (fresh) done = { id: fresh.id, undone: false };
						if (!done) continue;
						// Turned round at once, everything is as it was; and again, as it became.
						const after = { all: all(db), state: state() };
						const [back, again] = done.undone ? [redoStep, undoStep] : [undoStep, redoStep];
						back(db, gm, done.id);
						expect([all(db), state()]).toEqual([before.all, before.state]);
						again(db, gm, done.id);
						expect([all(db), state()]).toEqual([after.all, after.state]);
					}
					if (!resting) {
						for (const d of dates) status(() => deleteDayRoll(db, gm, d));
						expect(state()).toEqual([0, false]);
					}
				}
			},
			30000
		);
});

it('never takes an emptied history for a new one', () => {
	const db = running();
	const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
	drawWeather(db, gm, DAY, {}, luck(['JS']));
	const people = [{ id: don, kit: true }];
	rollDay(db, gm, DAY, { wet: 'dry', rations: 'full', fought: false, people }, thrown(2, 3));
	acceptDay(db, gm, DAY);
	clearHistory(db, gm);
	for (let n = 6; n < 15; n++) {
		drawWeather(db, gm, addDays('2046-11-01', n), {}, luck(['8S']));
		const { id } = atHand(db, gm).undo!;
		undoStep(db, gm, id);
		redoStep(db, gm, id);
		expect(conditionOf(db, gm, don)!.state.fatigue).toBe(1);
	}
});

it('does not do weather again under a roll made since', () => {
	const db = running();
	const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
	drawWeather(db, gm, DAY, {}, luck(['8S']));
	drawWeather(db, gm, DAY, {}, luck(['KC']));
	const second = atHand(db, gm).undo!.id;
	undoStep(db, gm, second);
	const people = [{ id: don, kit: true }];
	rollDay(db, gm, DAY, { wet: 'dry', rations: 'full', fought: false, people });
	const before = all(db);
	expect(status(() => redoStep(db, gm, second))).toBe(409);
	expect(atHand(db, gm).redo).toBeUndefined();
	expect(all(db)).toBe(before);
	expect(weather(db, DAY)).toEqual({ '11-05': 'mild clear' });
});

describe('a day whose roll has been made', () => {
	const ask = (id: string) => ({
		wet: 'dry',
		rations: 'full',
		fought: false,
		people: [{ id, kit: true }]
	});
	it('keeps the weather the roll was made on', () => {
		const db = running();
		const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
		drawWeather(db, gm, DAY, {}, luck(['8S']));
		const draw = atHand(db, gm).undo!.id;
		rollDay(db, gm, DAY, ask(don));
		expect(status(() => removeWeather(db, gm, DAY))).toBe(409);
		expect(status(() => drawWeather(db, gm, DAY, {}, luck(['KC'])))).toBe(409);
		// The same weather from another card changes nothing that the roll was made on.
		expect(status(() => drawWeather(db, gm, DAY, {}, luck(['9S'])))).toBeUndefined();
		undoStep(db, gm, atHand(db, gm).undo!.id);
		expect(status(() => setWeather(db, gm, DAY, { band: 'mild', condition: 'ice' }))).toBe(409);
		expect(status(() => undoStep(db, gm, draw))).toBe(409);
		// A storm from the day before stops short of it.
		drawWeather(db, gm, '2046-11-04', {}, luck(['RJ'], [3]));
		expect(weather(db, '2046-11-04', '2046-11-06')).toEqual({
			'11-04': 'bitter unnatural',
			'11-05': 'mild clear'
		});
		// Whether players have it can change all the same.
		holdWeather(db, gm, DAY, true);
		deleteDayRoll(db, gm, DAY);
		const gone = atHand(db, gm).undo!.id;
		drawWeather(db, gm, DAY, {}, luck(['2H']));
		// The roll cannot come back onto other weather than its own.
		expect(status(() => undoStep(db, gm, gone))).toBe(409);
		expect(history(db, gm).find((s) => s.id === gone)!.can).toBe(false);
	});
});

it('leaves a day the GM set by hand out of a storm, and takes one that was drawn', () => {
	const db = running();
	drawWeather(db, gm, '2046-11-06', {}, luck(['8S']));
	setWeather(db, gm, '2046-11-07', { band: 'bitter', condition: 'snap' });
	drawWeather(db, gm, DAY, {}, luck(['RJ'], [3]));
	expect(weather(db, DAY, '2046-11-07')).toEqual({
		'11-05': 'bitter unnatural 1/2',
		'11-06': 'bitter unnatural 2/2',
		'11-07': 'bitter snap'
	});
});

it('draws real cards and dice when nobody gives them', () => {
	const db = running('2046-12-01');
	drawWeather(db, gm, '2046-12-01', { through: '2047-01-31' });
	const days = listWeather(db, gm, '2046-12-01', '2047-01-31');
	expect(days.size).toBeGreaterThanOrEqual(62);
	expect(isJoker('RJ')).toBe(true);
});
