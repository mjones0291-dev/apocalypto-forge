import { addDays, OPENING, type Card, type Figures } from '@sw-char/engine';
import { describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import {
	getCalendar,
	moveClock,
	removeCalendar,
	saveCalendar,
	setClock,
	SUGGESTED
} from './calendar.ts';
import { CharacterError, createCharacter, removeCharacter } from './characters.ts';
import {
	acceptRoll,
	beginRoll,
	changeByHand,
	dropRoll,
	getCommunity,
	shareSheet,
	startSheet,
	undoLast
} from './communities.ts';
import { acceptDay, deleteDayRoll, rollDay } from './day-roll.ts';
import { migrate, openDb, schemaVersion, type Db } from './db.ts';
import { actInFight, createFight, getFight } from './fights.ts';
import { createGroup, setMember } from './groups.ts';
import { allMarks, atHand, history, markOf, redoStep, undoStep } from './history.ts';
import { listLog, listRemovedLog, purgeLog } from './log.ts';
import {
	acceptPassage,
	amendDue,
	amendPassage,
	beginPassage,
	dropPassage,
	getParty,
	getPassage,
	passageWaits,
	pickDue,
	refreshPassage,
	rerollHealing,
	saveParty,
	uncounted,
	type PassageAsk,
	type PassingLuck,
	type ShownPassage
} from './passage.ts';
import { changeCondition, conditionOf } from './play.ts';
import { veteran } from './veterans.ts';
import { listWeather, setWeather } from './weather.ts';
import { createEntry } from './world.ts';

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
	saveCalendar(db, gm, { ...SUGGESTED, date, time: '08:00' });
	return db;
}
const status = (work: () => unknown): number | undefined => {
	try {
		work();
	} catch (err) {
		if (err instanceof CharacterError) return err.status;
		throw err;
	}
	return undefined;
};
const luck = (dice: number[], cards: Card[] = []): PassingLuck => ({
	die: () => {
		const n = dice.shift();
		if (n === undefined) throw new Error('No throw left.');
		return n;
	},
	card: () => cards.shift()!
});
/** The same throws for the same seed. */
function seeded(seed: number): PassingLuck {
	let n = seed;
	const next = () => (n = (n * 48271) % 2147483647);
	return {
		die: (sides) => (next() % sides) + 1,
		card: () => (['5C', '7D', 'KC', 'QD', 'JC', '3S'] as Card[])[next() % 6]!
	};
}
const clock = (db: Db) => {
	const c = getCalendar(db, gm)!;
	return `${c.date} ${c.time}`;
};
const pass = (db: Db, days: number, l?: PassingLuck, since?: string) => {
	const c = getCalendar(db, gm)!;
	beginPassage(
		db,
		gm,
		clock(db),
		{ date: addDays(c.date, days), time: c.time, ...(since ? { since } : {}) },
		l
	);
};
const list = (db: Db): ShownPassage => {
	const p = getPassage(db, gm);
	if (!p || !('list' in p)) throw new Error(`No list: ${JSON.stringify(p)}`);
	return p.list;
};
const accept = (db: Db, l?: PassingLuck) => acceptPassage(db, gm, list(db).seen, l);
const undo = (db: Db) => undoStep(db, gm, atHand(db, gm).undo!.id);
const redo = (db: Db) => redoStep(db, gm, atHand(db, gm).redo!.id);
/** The form as the page would send it. */
const asShown = (db: Db, more: Partial<PassageAsk> = {}): PassageAsk => {
	const p = list(db);
	return {
		weather: p.weather.filter((w) => w.on).map((w) => w.date),
		rest: Object.fromEntries(p.people.map((x) => [x.id, { on: x.rests, levels: x.levels }])),
		heal: Object.fromEntries(
			p.people.map((x) => [x.id, { on: x.heals, ...(x.from ? { from: x.from } : {}) }])
		),
		log: p.log,
		...more
	};
};
const hero = (db: Db, patch: Record<string, unknown> = {}, which = 'anathema-vice') => {
	const id = createCharacter(db, gm, veteran(which)!.doc);
	if (Object.keys(patch).length) changeCondition(db, gm, id, patch);
	return id;
};
const body = (db: Db, id: string) => {
	const { wounds, fatigue, incapacitated } = conditionOf(db, gm, id)!.state;
	return { wounds, fatigue, incapacitated };
};
function hill(db: Db, figures: Partial<Figures> = {}, label = 'November 2046') {
	const id = createEntry(db, gm, { kind: 'place', name: 'Radio Hill' });
	startSheet(db, gm, id, { ...OPENING, ...figures });
	changeByHand(db, gm, id, sheet(db, id).revision, { do: 'month', label });
	return id;
}
const sheet = (db: Db, id: string) => getCommunity(db, gm, id)!;
/** Everything there is, but for when it was done and what has been undone. */
const all = (db: Db, ids: { heroes?: string[]; places?: string[] } = {}) =>
	JSON.stringify({
		calendar: getCalendar(db, gm),
		marks: allMarks(db),
		weather: [...listWeather(db, gm, '2046-01-01', '2047-12-31')],
		log: listLog(db, gm).map((e) => ({ ...e, revision: 0 })),
		bodies: (ids.heroes ?? []).map((id) => body(db, id)),
		sheets: (ids.places ?? []).map((id) => sheet(db, id).state)
	});

describe('what comes due', () => {
	it('changes nothing until it is accepted, and is taken back by one undo', () => {
		const db = running('2047-01-10');
		const places = [hill(db, {}, 'January 2047')];
		const heroes = [hero(db, { wounds: 2, fatigue: 1 })];
		saveParty(db, gm, { people: 4, horses: 2, rations: 50, fodder: 10 });
		const before = all(db, { heroes, places });

		// Two healing rolls that do nothing and heal one, then the month's own rolls.
		pass(db, 20, seeded(7));
		expect(all(db, { heroes, places })).toBe(before);
		for (const p of list(db).places)
			for (const i of p.items)
				if (i.draft?.outcome.open.length) pickDue(db, gm, p.id, i.key, false, seeded(3));
		amendPassage(db, gm, asShown(db, { weather: ['2047-01-12', '2047-01-20'] }), seeded(5));
		accept(db, seeded(11));
		const after = all(db, { heroes, places });
		expect(after).not.toBe(before);
		expect(clock(db)).toBe('2047-01-30 08:00');
		expect(passageWaits(db)).toBe(false);
		expect(listWeather(db, gm, '2047-01-11', '2047-01-30').size).toBeGreaterThanOrEqual(2);
		// 4 people for 20 days want 80; 2 horses in winter want 40.
		expect(getParty(db)).toMatchObject({ rations: 0, fodder: 0 });
		expect(listLog(db, gm)).toHaveLength(1);
		expect(listLog(db, gm)[0]).toMatchObject({ title: '20 days go by', shared: false, text: '' });

		undo(db);
		expect(all(db, { heroes, places })).toBe(before);
		redo(db);
		expect(all(db, { heroes, places })).toBe(after);
		undo(db);
		expect(all(db, { heroes, places })).toBe(before);
	});

	it('is the GM’s alone', () => {
		const db = running();
		expect(
			status(() => beginPassage(db, will, clock(db), { date: '2046-11-06', time: '08:00' }))
		).toBe(403);
		pass(db, 1);
		for (const work of [
			() => getPassage(db, will),
			() => dropPassage(db, will),
			() => acceptPassage(db, will, ''),
			() => refreshPassage(db, will),
			() => uncounted(db, will),
			() => saveParty(db, will, {})
		])
			expect(status(work)).toBe(403);
	});

	it('counts what the clock has passed over, and only once', () => {
		const db = running();
		moveClock(db, gm, clock(db), 'day');
		moveClock(db, gm, clock(db), 'day');
		expect(uncounted(db, gm)).toEqual({ since: '2046-11-05', days: 2 });
		saveParty(db, gm, { people: 3, horses: 0, rations: 30, fodder: 0 });
		pass(db, 1);
		expect(list(db)).toMatchObject({ days: 3, rations: { due: 9, left: 21 } });
		accept(db);
		expect(uncounted(db, gm)).toEqual({ since: '2046-11-08', days: 0 });
		pass(db, 0);
		expect(list(db).rations).toBeUndefined();
	});

	it('can be counted from another day, and does not count what was before it', () => {
		const db = running('2046-12-01');
		const id = hill(db);
		const who = hero(db, { wounds: 1 });
		setClock(db, gm, clock(db), { date: '2047-06-01', time: '08:00' });
		expect(status(() => pass(db, 0))).toBe(400);
		pass(db, 2, seeded(3), '2047-05-31');
		expect(list(db)).toMatchObject({ days: 3, places: [] });
		expect(list(db).people[0]).toMatchObject({ from: '2047-05-31', rolls: [] });
		accept(db);
		expect(markOf(db, `weeks:${id}`)).toBe('2047-05-31');
		expect(markOf(db, `heals:${who}`)).toBe('2047-05-31');
		undo(db);
		expect(markOf(db, 'settled')).toBe('2046-12-01');
	});

	it('has nothing new to count when the clock was set back', () => {
		const db = running();
		pass(db, 10);
		accept(db);
		setClock(db, gm, clock(db), { date: '2046-11-10', time: '08:00' });
		saveParty(db, gm, { people: 3, horses: 0, rations: 30, fodder: 0 });
		pass(db, 1);
		expect(list(db).days).toBe(0);
		accept(db);
		expect(markOf(db, 'settled')).toBe('2046-11-15');
	});
});

describe('the party’s stores', () => {
	it('feeds horses from the fodder only in winter, unless the GM says how much', () => {
		const db = running('2046-11-28');
		saveParty(db, gm, { people: 5, horses: 2, rations: 20, fodder: 30 });
		pass(db, 5);
		// The first three days of December.
		expect(list(db).fodder).toMatchObject({ due: 6, left: 24 });
		expect(list(db).rations).toMatchObject({ due: 25, taken: 20, left: 0, short: 5 });
		amendPassage(db, gm, asShown(db, { rations: { on: false }, fodder: { on: true, amount: 10 } }));
		accept(db);
		expect(getParty(db)).toMatchObject({ rations: 20, fodder: 20 });
		undo(db);
		expect(getParty(db)).toMatchObject({ rations: 20, fodder: 30 });
	});
	it('refuses what is no number, and can be undone', () => {
		const db = running();
		const party = { people: 4, horses: 0, rations: 12, fodder: 0 };
		expect(status(() => saveParty(db, gm, { ...party, rations: NaN }))).toBe(400);
		expect(status(() => saveParty(db, gm, { ...party, people: 1.5 }))).toBe(400);
		saveParty(db, gm, party);
		undo(db);
		expect(getParty(db)).toBeUndefined();
	});
});

describe('rest and healing', () => {
	const roll = (db: Db, who: string, date: string, die: number) => {
		setWeather(db, gm, date, { band: 'hard', condition: 'clear' });
		rollDay(
			db,
			gm,
			date,
			{ wet: 'dry', rations: 'full', fought: false, people: [{ id: who, kit: false }] },
			() => die
		);
		acceptDay(db, gm, date);
	};

	it('gives back a level of Fatigue a night, from the night after the last that was given', () => {
		const db = running();
		const who = hero(db, { fatigue: 1 });
		roll(db, who, '2046-11-07', 2);
		expect(body(db, who).fatigue).toBe(2);
		pass(db, 3);
		expect(list(db).people[0]).toMatchObject({ nights: 1, levels: 1, after: { fatigue: 1 } });
		amendPassage(db, gm, asShown(db, { rest: { [who]: { on: false } } }));
		expect(list(db).people[0]!.after.fatigue).toBe(2);
		amendPassage(db, gm, asShown(db, { rest: { [who]: { on: true, levels: 2 } } }));
		accept(db);
		expect(body(db, who).fatigue).toBe(0);
	});

	it('keeps the Fatigue of a day’s roll right, whichever is undone or deleted', () => {
		const db = running();
		const who = hero(db);
		roll(db, who, '2046-11-05', 2);
		expect(body(db, who).fatigue).toBe(1);
		pass(db, 1);
		accept(db);
		expect(body(db, who).fatigue).toBe(0);
		// Slept off already, so deleting the roll takes nothing more.
		deleteDayRoll(db, gm, '2046-11-05');
		expect(body(db, who).fatigue).toBe(0);
		// The night cannot be taken back while the roll it mended is gone.
		const night = history(db, gm).find((s) => s.what.startsWith('1 day'))!;
		expect(night).toMatchObject({ can: false, after: expect.stringContaining('deleted') });
		undo(db);
		undo(db);
		expect(body(db, who).fatigue).toBe(1);
		deleteDayRoll(db, gm, '2046-11-05');
		expect(body(db, who).fatigue).toBe(0);
	});

	it('brings someone up again whom Fatigue or a healed Wound had down', () => {
		const db = running();
		const tired = hero(db, { fatigue: 3 });
		const hurt = hero(db, { wounds: 3, incapacitated: true });
		pass(db, 5, luck([8, 8, 8, 1, 8, 8, 8, 1]));
		accept(db);
		expect(body(db, tired)).toMatchObject({ fatigue: 0, incapacitated: false });
		expect(body(db, hurt).wounds).toBeLessThan(3);
		expect(body(db, hurt).incapacitated).toBe(false);
		undo(db);
		expect(body(db, tired)).toMatchObject({ fatigue: 3, incapacitated: true });
		expect(body(db, hurt)).toMatchObject({ wounds: 3, incapacitated: true });
	});

	it('takes typed dice, Support and another day to count from, and a Benny', () => {
		const db = running();
		const who = hero(db, { wounds: 1 });
		pass(db, 4, luck([]));
		expect(list(db).people[0]!.rolls).toEqual([]);
		amendPassage(
			db,
			gm,
			asShown(db, { heal: { [who]: { on: true, from: '2046-11-02' } } }),
			luck([2, 2])
		);
		expect(list(db).people[0]!.rolls).toMatchObject([{ date: '2046-11-07', healed: 0 }]);
		amendPassage(
			db,
			gm,
			asShown(db, { heal: { [who]: { on: true, from: '2046-11-02', typed: { 0: { die: 3 } } } } })
		);
		const three = list(db).people[0]!.rolls[0]!.total;
		amendPassage(
			db,
			gm,
			asShown(db, { heal: { [who]: { on: true, from: '2046-11-02', other: 1 } } })
		);
		expect(list(db).people[0]!.rolls[0]!.total).toBe(three + 1);
		// The worse roll is not taken; the better is.
		rerollHealing(db, gm, who, 0, luck([2, 2]));
		expect(list(db).people[0]!.rolls[0]!.total).toBe(three + 1);
		rerollHealing(db, gm, who, 0, luck([5, 5]));
		expect(list(db).people[0]!.after.wounds).toBe(0);
		accept(db);
		expect(markOf(db, `heals:${who}`)).toBeUndefined();
	});

	it('leaves those in a fight alone, and will not turn a step round under one', () => {
		const db = running();
		const who = hero(db, { wounds: 2, fatigue: 1 });
		const fight = () =>
			createFight(db, gm, 'Ambush', [{ characterId: who, count: 1, side: 'heroes' }]);
		const first = fight();
		pass(db, 5, seeded(2));
		const busy = list(db).people[0]!;
		expect(busy).toMatchObject({ busy: true, heals: false, rests: false, after: busy.before });
		accept(db);
		expect(body(db, who)).toMatchObject({ wounds: 2, fatigue: 1 });
		// Healing is still counted from when it was.
		expect(markOf(db, `heals:${who}`)).toBe('2046-11-05');
		actInFight(db, gm, first, getFight(db, gm, first).revision, { type: 'end' });
		pass(db, 1, seeded(4));
		expect(list(db).people[0]!.rolls).toHaveLength(1);
		accept(db);
		fight();
		expect(atHand(db, gm).stuck!.why).toMatch(/in a fight/);
		expect(status(() => undoStep(db, gm, history(db, gm)[0]!.id))).toBe(409);
	});

	it('follows only the chosen group', () => {
		const db = running();
		const a = hero(db, { fatigue: 1 });
		hero(db, { fatigue: 1 });
		const group = createGroup(db, gm, 'Scouts');
		setMember(db, gm, group, a, 1);
		saveParty(db, gm, { group, people: 1, horses: 0, rations: 5, fodder: 0 });
		pass(db, 1);
		expect(list(db).people.map((p) => p.id)).toEqual([a]);
	});

	it('turns round its own part when someone was healed otherwise since, and says so', () => {
		const db = running();
		const who = hero(db, { fatigue: 2 });
		pass(db, 1);
		accept(db);
		expect(body(db, who).fatigue).toBe(1);
		changeCondition(db, gm, who, { fatigue: 0 });
		undo(db);
		expect(body(db, who).fatigue).toBe(1);
		expect(history(db, gm)[0]!.note).toContain('look at their Wounds');
	});

	it('gets along without someone who has left the roster', () => {
		const db = running();
		const who = hero(db, { fatigue: 1 });
		pass(db, 1);
		accept(db);
		removeCharacter(db, gm, who);
		undo(db);
		redo(db);
		expect(clock(db)).toBe('2046-11-06 08:00');
	});

	it('wants another look when someone’s state has changed in the meantime', () => {
		const db = running();
		const who = hero(db, { fatigue: 1 });
		pass(db, 1);
		const { seen } = list(db);
		changeCondition(db, gm, who, { fatigue: 2 });
		expect(status(() => acceptPassage(db, gm, seen))).toBe(409);
		changeCondition(db, gm, who, { fatigue: 0, wounds: 1 });
		dropPassage(db, gm);
		pass(db, 5, seeded(4));
		changeCondition(db, gm, who, { wounds: 3 });
		const now = getPassage(db, gm)!;
		if ('stale' in now) refreshPassage(db, gm, seeded(9));
		expect(list(db).people[0]!.before.wounds).toBe(3);
	});
});

describe('community sheets', () => {
	/** From 20 January 2047: winter weeks, and the new moon of the 26th. */
	const january = () => {
		const db = running('2047-01-20');
		const id = hill(db, {}, 'January 2047');
		return { db, id };
	};

	it('adds its steps to the sheet and takes them off together', () => {
		const { db, id } = january();
		pass(db, 14, luck([5, 3], ['5C']));
		expect(list(db).places[0]!.items.map((i) => i.kind)).toEqual([
			'month',
			'trade',
			'growth',
			'card',
			'weeks'
		]);
		accept(db);
		const now = sheet(db, id);
		expect(now.state.months.at(-1)!.label).toBe('February 2047');
		expect(now.state.food).toBe(100);
		undo(db);
		expect(sheet(db, id).state.food).toBe(110);
		expect(sheet(db, id).state.months).toHaveLength(1);
		redo(db);
		expect(sheet(db, id).state).toEqual(now.state);
	});

	it('will not be undone under what came after on the sheet, and says what', () => {
		const { db, id } = january();
		pass(db, 7, luck([5, 3], ['5C']));
		accept(db);
		changeByHand(db, gm, id, sheet(db, id).revision, { do: 'note', text: 'A stranger came.' });
		const hand = atHand(db, gm);
		expect(hand.undo).toBeUndefined();
		expect(hand.stuck!.why).toMatch(/Radio Hill.*gone on since/);
		undoLast(db, gm, id, sheet(db, id).revision);
		// Undoing one of its own steps on the sheet does no harm either.
		undoLast(db, gm, id, sheet(db, id).revision);
		undo(db);
		expect(sheet(db, id).state.months).toHaveLength(1);
		expect(sheet(db, id).state.food).toBe(110);
		expect(sheet(db, id).sheet.history).toHaveLength(1);
	});

	it('waits for a roll on the sheet itself', () => {
		const { db, id } = january();
		pass(db, 7, luck([5, 3], ['5C']));
		beginRoll(db, gm, id, sheet(db, id).revision, 'haul');
		expect(getPassage(db, gm)).toMatchObject({ stale: expect.stringContaining('Radio Hill') });
		refreshPassage(db, gm);
		expect(list(db).places[0]!.waiting).toBe(true);
		expect(status(() => accept(db))).toBe(409);
		// Left out, it is in nobody's way.
		pickDue(db, gm, id, undefined, false);
		accept(db);
		expect(markOf(db, `weeks:${id}`)).toBe('2047-01-27');
		dropRoll(db, gm, id, sheet(db, id).revision);
		expect(sheet(db, id).state.food).toBe(110);
	});

	it('asks what goes short, and will not go on without an answer', () => {
		const { db, id } = january();
		changeByHand(db, gm, id, sheet(db, id).revision, {
			do: 'set',
			figures: { ...OPENING, road: false },
			why: ''
		});
		pass(db, 6, luck([2, 3], ['5C']));
		expect(list(db).open).toHaveLength(1);
		expect(status(() => accept(db))).toBe(400);
		const { key } = list(db).places[0]!.items.find((i) => i.kind === 'trade')!;
		amendDue(db, gm, id, key, () => ({ answers: { short: 'fuel' } }));
		accept(db);
		expect(sheet(db, id).state.shortages).toHaveLength(1);
	});

	it('shows players of a shared sheet nothing that is the GM’s', () => {
		const { db, id } = january();
		shareSheet(db, gm, id, true);
		pass(db, 7, luck([5, 3], ['5C']));
		accept(db);
		const steps = sheet(db, id).sheet.history;
		expect(JSON.stringify(steps.at(-1))).not.toMatch(/gmNote/);
		expect(steps.at(-1)!.title).toBe('1 week goes by');
	});

	it('offers the restock at the end of October, and not twice', () => {
		const db = running('2046-10-28');
		const id = hill(db, { food: 30 }, 'October 2046');
		pass(db, 5, luck([5, 5, 5, 5], ['5C']));
		const due = list(db).places[0]!.items.find((i) => i.kind === 'restock')!;
		expect(due).toMatchObject({ date: '2046-10-31', on: true });
		dropPassage(db, gm);
		beginRoll(db, gm, id, sheet(db, id).revision, 'restock', undefined, luck([5]));
		acceptRoll(db, gm, id, sheet(db, id).revision, {});
		pass(db, 5, luck([5, 5, 5, 5], ['5C']));
		expect(list(db).places[0]!.items.find((i) => i.kind === 'restock')!.on).toBe(false);
	});

	it('comes to the same a day at a time as all at once', () => {
		const total = (steps: number[]) => {
			const db = running('2046-12-01');
			const id = hill(db, { food: 150 }, 'December 2046');
			saveParty(db, gm, { people: 4, horses: 3, rations: 1000, fodder: 1000 });
			for (const n of steps) {
				// No month's rolls, which are dice: the weeks and the stores.
				pass(db, n, seeded(1));
				for (const i of list(db).places[0]?.items ?? [])
					if (i.kind === 'month') pickDue(db, gm, id, i.key, false, seeded(1));
				accept(db);
			}
			return {
				food: sheet(db, id).state.food,
				party: getParty(db),
				marks: allMarks(db).map((m) => m.value)
			};
		};
		const whole = total([40]);
		expect(whole.food).toBe(150 - 25);
		expect(total(Array.from({ length: 40 }, () => 1))).toEqual(whole);
		expect(total([3, 9, 1, 20, 7])).toEqual(whole);
	});
});

describe('the list itself', () => {
	it('waits alone, and is brought up to date when the clock has moved', () => {
		const db = running();
		pass(db, 3);
		expect(status(() => pass(db, 1))).toBe(409);
		moveClock(db, gm, clock(db), 'hour');
		expect(getPassage(db, gm)).toMatchObject({ stale: 'The clock has been moved' });
		expect(status(() => acceptPassage(db, gm, ''))).toBe(409);
		refreshPassage(db, gm);
		accept(db);
		expect(clock(db)).toBe('2046-11-08 08:00');
	});
	it('goes only forward', () => {
		const db = running();
		expect(
			status(() => beginPassage(db, gm, clock(db), { date: '2046-11-04', time: '08:00' }))
		).toBe(400);
		expect(status(() => beginPassage(db, gm, clock(db), { date: 'soon', time: '08:00' }))).toBe(
			400
		);
	});
	it('writes in the log only when asked, and an entry deleted for good is no trouble', () => {
		const db = running();
		saveParty(db, gm, { people: 1, horses: 0, rations: 5, fodder: 0 });
		pass(db, 1);
		amendPassage(db, gm, asShown(db, { log: false }));
		accept(db);
		expect(listLog(db, gm)).toEqual([]);
		pass(db, 1);
		accept(db);
		undo(db);
		expect(listRemovedLog(db, gm)).toHaveLength(1);
		purgeLog(db, gm);
		redo(db);
		expect(getParty(db)!.rations).toBe(3);
	});
	it('goes with the calendar, and comes back with it', () => {
		const db = running();
		saveParty(db, gm, { people: 1, horses: 0, rations: 5, fodder: 0 });
		pass(db, 2);
		accept(db);
		const before = all(db);
		removeCalendar(db, gm);
		expect(allMarks(db)).toEqual([]);
		undo(db);
		expect(all(db)).toBe(before);
	});
	it('starts counting a calendar that was there before from its date', () => {
		const db = open(18);
		db.prepare("INSERT INTO settings (key, value) VALUES ('calendar', ?)").run(
			JSON.stringify({ ...SUGGESTED, date: '2046-11-20' })
		);
		migrate(db);
		expect(db.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: schemaVersion });
		expect(markOf(db, 'settled')).toBe('2046-11-20');
		const empty = open(18);
		migrate(empty);
		expect(allMarks(empty)).toEqual([]);
	});
	it.each(Array.from({ length: 12 }, (_, i) => i + 1))(
		'comes back to where it was through any run of undoing and doing again, %i',
		(seed) => {
			const db = running('2046-12-20');
			const places = [hill(db, { food: 20 + seed * 5 }, 'December 2046')];
			const heroes = [hero(db, { wounds: seed % 4, fatigue: seed % 3 }), hero(db, { wounds: 1 })];
			saveParty(db, gm, { people: 2, horses: 1, rations: 40, fodder: 20 });
			const states = [all(db, { heroes, places })];
			const l = seeded(seed * 97);
			for (const n of [6, 11, 1, 15]) {
				pass(db, n, l);
				for (const p of list(db).places)
					for (const i of p.items)
						if (i.draft?.outcome.open.length) pickDue(db, gm, p.id, i.key, false, l);
				amendPassage(
					db,
					gm,
					asShown(db, {
						weather: list(db)
							.weather.slice(0, 2)
							.map((w) => w.date)
					}),
					l
				);
				accept(db, l);
				states.push(all(db, { heroes, places }));
			}
			for (const at of [3, 2, 1, 0]) {
				undo(db);
				expect(all(db, { heroes, places })).toBe(states[at]);
			}
			for (const at of [1, 2, 3, 4]) {
				redo(db);
				expect(all(db, { heroes, places })).toBe(states[at]);
			}
		}
	);
});
