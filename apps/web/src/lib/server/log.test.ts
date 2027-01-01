import { describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import { bestiaryEntry } from './bestiary.ts';
import {
	getCalendar,
	monthTurns,
	moveClock,
	nowOf,
	openCalendar,
	saveCalendar,
	setClock,
	SUGGESTED
} from './calendar.ts';
import {
	blankCharacter,
	CharacterError,
	createCharacter,
	removeCharacter,
	setVisibility,
	unremoveCharacter
} from './characters.ts';
import { migrate, openDb, type Db } from './db.ts';
import { actInFight, createFight, deleteFight, getFight, type FightRequest } from './fights.ts';
import {
	fromFight,
	getLogEntry,
	listLog,
	listRemovedLog,
	logOf,
	logVersions,
	purgeLog,
	putBackLog,
	removeLog,
	saveLog,
	seenLog,
	shareLog,
	unremoveLog,
	writeLog,
	type LogInput
} from './log.ts';
import { veteran } from './veterans.ts';
import { ANY_PLAYER, createEntry, listWorld, removeEntry, shareEntry } from './world.ts';

const user = (id: string, role: 'gm' | 'player'): SessionUser => ({
	id,
	username: id,
	displayName: id,
	role
});
const gm = user('gm', 'gm');
const will = user('will', 'player');
const mike = user('mike', 'player');

function open(upTo?: number): Db {
	const db = openDb(':memory:', upTo);
	const add = db.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will, mike]) add.run(u.id, u.username, u.displayName, u.role);
	return db;
}
/** The clock stands at noon on 5 November 2046, and players may look. */
function running(): Db {
	const db = open();
	saveCalendar(db, gm, { ...SUGGESTED, date: '2046-11-05', time: '12:00', shared: true });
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
const write = (db: Db, title: string, more: Partial<LogInput> = {}) =>
	writeLog(db, gm, { date: '2046-11-01', title, ...more });
const titles = (log: { title: string }[]) => log.map((e) => e.title);

describe('the calendar', () => {
	it('is not there until the GM sets it, and not for players until it is opened', () => {
		const db = open();
		expect(getCalendar(db, gm)).toBeUndefined();
		expect(status(() => openCalendar(db, gm, true))).toBe(409);
		saveCalendar(db, gm, SUGGESTED);
		expect(getCalendar(db, gm)).toEqual(SUGGESTED);
		expect(getCalendar(db, will)).toBeUndefined();
		openCalendar(db, gm, true);
		expect(getCalendar(db, will)?.date).toBe('2046-10-29');
		openCalendar(db, gm, false);
		expect(getCalendar(db, will)).toBeUndefined();
	});
	it('is for the GM alone to change', () => {
		const db = running();
		const was = '2046-11-05 12:00';
		for (const work of [
			() => saveCalendar(db, will, SUGGESTED),
			() => setClock(db, will, was, { date: '2046-12-01', time: '10:00' }),
			() => moveClock(db, will, was, 'day'),
			() => openCalendar(db, will, false),
			() => monthTurns(db, will)
		])
			expect(status(work)).toBe(403);
		expect(getCalendar(db, gm)?.date).toBe('2046-11-05');
	});
	it('refuses what is no date, time or place', () => {
		const db = running();
		const before = getCalendar(db, gm);
		const { station } = SUGGESTED;
		for (const bad of [
			{ ...SUGGESTED, date: '2046-02-30' },
			{ ...SUGGESTED, date: '' },
			{ ...SUGGESTED, time: '25:00' },
			{ ...SUGGESTED, station: { ...station, lat: 91 } },
			{ ...SUGGESTED, station: { ...station, lon: NaN } },
			{ ...SUGGESTED, station: { ...station, utc: 30 } },
			{ ...SUGGESTED, station: { ...station, name: ' ' } }
		])
			expect(status(() => saveCalendar(db, gm, bad))).toBe(400);
		expect(getCalendar(db, gm)).toEqual(before);
	});
	it('moves its clock by an hour, a day, or to the next sunrise or sunset', () => {
		const db = running();
		const at = () => {
			const c = getCalendar(db, gm)!;
			return `${c.date} ${c.time}`;
		};
		const go = (move: string) => {
			moveClock(db, gm, at(), move);
			return at();
		};
		expect(go('sunset')).toBe('2046-11-05 17:03');
		expect(go('sunset')).toBe('2046-11-06 17:02');
		expect(go('sunrise')).toMatch(/^2046-11-07 06:3[78]$/);
		setClock(db, gm, at(), { date: '2046-12-31', time: '23:30' });
		expect(go('hour')).toBe('2047-01-01 00:30');
		expect(go('day')).toBe('2047-01-02 00:30');
		expect(status(() => go('week'))).toBe(400);
	});
	it('is not moved from where it no longer stands', () => {
		const db = running();
		moveClock(db, gm, '2046-11-05 12:00', 'day');
		expect(status(() => moveClock(db, gm, '2046-11-05 12:00', 'day'))).toBe(409);
		expect(getCalendar(db, gm)?.date).toBe('2046-11-06');
	});
	it('tells how light it is, and when a community’s month turns', () => {
		const db = running();
		expect(nowOf(getCalendar(db, gm)!)).toMatchObject({
			place: 'Radio Hill',
			light: { sun: 'day', moonUp: false },
			today: { phase: 'First quarter' }
		});
		expect(monthTurns(db, gm)).toEqual({
			today: '2046-11-05',
			last: '2046-10-29',
			next: '2046-11-27'
		});
		expect(monthTurns(open(), gm)).toBeUndefined();
	});
});

describe('the log', () => {
	it('keeps entries in the order things happened', () => {
		const db = running();
		write(db, 'evening', { time: '18:00' });
		write(db, 'morning', { time: '06:30' });
		write(db, 'all day');
		write(db, 'before', { date: '2046-10-30', time: '23:00' });
		expect(titles(listLog(db, gm))).toEqual(['before', 'all day', 'morning', 'evening']);
		expect(titles(listLog(db, gm, { from: '2046-11-01', to: '2046-11-01' }))).toHaveLength(3);
		expect(titles(listLog(db, gm, { words: 'MORN' }))).toEqual(['morning']);
	});
	it('is for the GM alone to read whole and to write', () => {
		const db = running();
		const id = write(db, 'Council', { shared: true });
		for (const work of [
			() => listLog(db, will),
			() => getLogEntry(db, will, id),
			() => writeLog(db, will, { date: '2046-11-01', title: 'x' }),
			() => saveLog(db, will, id, 1, { date: '2046-11-01', title: 'x' }),
			() => shareLog(db, will, id, false),
			() => removeLog(db, will, id),
			() => unremoveLog(db, will, id),
			() => listRemovedLog(db, will),
			() => fromFight(db, will, 'x')
		])
			expect(status(work)).toBe(403);
	});
	it('refuses what is no entry', () => {
		const db = running();
		for (const bad of [
			{ date: '2046-11-31' },
			{ title: '  ' },
			{ time: '7:00' },
			{ text: 'x'.repeat(20_001) }
		])
			expect(status(() => write(db, 'Council', bad))).toBe(400);
		expect(
			status(() => write(db, 'Council', { links: [{ kind: 'character', id: 'nobody' }] }))
		).toBe(404);
		expect(listLog(db, gm)).toEqual([]);
	});
	it('is saved over only as it was opened', () => {
		const db = running();
		const id = write(db, 'Council');
		saveLog(db, gm, id, 1, { date: '2046-11-02', title: 'The council', gmNotes: 'a\r\nb' });
		expect(getLogEntry(db, gm, id)).toMatchObject({
			date: '2046-11-02',
			title: 'The council',
			gmNotes: 'a\nb',
			revision: 2
		});
		expect(status(() => saveLog(db, gm, id, 1, { date: '2046-11-02', title: 'x' }))).toBe(409);
	});
	it('comes back unshared when it has been removed', () => {
		const db = running();
		const id = write(db, 'Council', { shared: true });
		removeLog(db, gm, id);
		expect(listLog(db, gm)).toEqual([]);
		expect(seenLog(db, will)).toEqual([]);
		expect(titles(listRemovedLog(db, gm))).toEqual(['Council']);
		unremoveLog(db, gm, id);
		expect(getLogEntry(db, gm, id).shared).toBe(false);
		expect(status(() => unremoveLog(db, gm, id))).toBe(404);
	});
});

describe('what players see of the log', () => {
	it('is what is shared, without the notes, and only while the calendar is open', () => {
		const db = running();
		write(db, 'Secret', { text: 'hidden words' });
		const id = write(db, 'Council', { shared: true, text: 'They met.', gmNotes: 'MARKER' });
		expect(seenLog(db, will)).toEqual([
			{ id, date: '2046-11-01', title: 'Council', text: 'They met.', links: [] }
		]);
		expect(JSON.stringify(seenLog(db, will))).not.toContain('MARKER');
		expect(seenLog(db, will, { words: 'marker' })).toEqual([]);
		expect(listLog(db, gm).map((e) => e.seen)).toEqual([false, true]);
		openCalendar(db, gm, false);
		expect(seenLog(db, will)).toEqual([]);
		expect(listLog(db, gm).some((e) => e.seen)).toBe(false);
	});
	it('waits for the clock', () => {
		const db = running();
		const on = (title: string, date: string, time?: string) =>
			write(db, title, { date, ...(time ? { time } : {}), shared: true });
		on('tomorrow', '2046-11-06');
		on('tonight', '2046-11-05', '17:20');
		on('now', '2046-11-05', '12:00');
		on('today', '2046-11-05');
		expect(titles(seenLog(db, will))).toEqual(['today', 'now']);
		moveClock(db, gm, '2046-11-05 12:00', 'day');
		expect(titles(seenLog(db, will))).toEqual(['today', 'now', 'tonight', 'tomorrow']);
	});
	it('names what an entry is about only where they may see the thing', () => {
		const db = running();
		const mill = createEntry(db, gm, { kind: 'place', name: 'MILL' });
		const vault = createEntry(db, gm, { kind: 'place', name: 'VAULT' });
		shareEntry(db, gm, mill, true);
		const ash = createCharacter(db, will, blankCharacter('ASH'));
		const spy = createCharacter(db, gm, bestiaryEntry('covenant-regular')!.doc);
		const fight = createFight(db, gm, 'AMBUSH', [{ characterId: spy, count: 1, side: 'foes' }]);
		const id = write(db, 'Council', {
			shared: true,
			links: [
				{ kind: 'entry', id: mill },
				{ kind: 'entry', id: vault },
				{ kind: 'character', id: ash },
				{ kind: 'character', id: spy },
				{ kind: 'fight', id: fight }
			]
		});
		const names = (who: SessionUser) => seenLog(db, who)[0]!.links.map((l) => l.name);
		expect(getLogEntry(db, gm, id).links).toHaveLength(5);
		expect(names(will)).toEqual(['ASH', 'MILL']);
		// Another player's own character, which that player has not shared.
		expect(names(mike)).toEqual(['MILL']);
		expect(names(ANY_PLAYER)).toEqual(['MILL']);
		setVisibility(db, will, ash, 'party');
		expect(names(mike)).toEqual(['ASH', 'MILL']);
		// Nor do words or a page find what is not named.
		expect(seenLog(db, mike, { words: 'vault' })).toEqual([]);
		expect(logOf(db, mike, { kind: 'entry', id: vault })).toEqual([]);
		expect(logOf(db, mike, { kind: 'entry', id: mill })).toEqual([
			{ id, date: '2046-11-01', title: 'Council' }
		]);
		expect(logOf(db, gm, { kind: 'entry', id: vault })).toHaveLength(1);
	});
});

describe('what an entry is about', () => {
	it('is lost to view while that is removed, and is there again when it is back', () => {
		const db = running();
		const ash = createCharacter(db, will, blankCharacter('Ash'));
		const mill = createEntry(db, gm, { kind: 'place', name: 'Mill' });
		const id = write(db, 'Council', {
			links: [
				{ kind: 'character', id: ash },
				{ kind: 'character', id: ash },
				{ kind: 'entry', id: mill }
			]
		});
		const names = () => getLogEntry(db, gm, id).links.map((l) => l.name);
		expect(names()).toEqual(['Ash', 'Mill']);
		removeCharacter(db, gm, ash);
		removeEntry(db, gm, mill);
		expect(names()).toEqual([]);
		// Saved meanwhile from a form that cannot show them.
		saveLog(db, gm, id, 1, { date: '2046-11-01', title: 'The council', links: [] });
		unremoveCharacter(db, gm, ash);
		expect(names()).toEqual(['Ash']);
		saveLog(db, gm, id, 2, { date: '2046-11-01', title: 'The council', links: [] });
		expect(names()).toEqual([]);
	});
});

describe('a fight in the log', () => {
	function fought(shared: boolean) {
		const db = running();
		const don = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
		const regular = createCharacter(db, gm, bestiaryEntry('covenant-regular')!.doc);
		const sergeant = createCharacter(db, gm, bestiaryEntry('covenant-sergeant')!.doc);
		const id = createFight(db, gm, 'Secret ambush', [
			{ characterId: don, count: 1, side: 'heroes' },
			{ characterId: regular, count: 3, side: 'foes' },
			{ characterId: sergeant, count: 1, side: 'foes' }
		]);
		const act = (ask: FightRequest) => actInFight(db, gm, id, getFight(db, gm, id).revision, ask);
		const of = (character: string) =>
			getFight(db, gm, id).fight.combatants.filter((c) => c.characterId === character);
		if (shared) {
			act({ type: 'share', on: true });
			act({
				type: 'show',
				who: [{ ids: of(regular).map((c) => c.id), name: 'Gray coat' }]
			});
		}
		act({ type: 'deal' });
		act({ type: 'change', id: of(regular)[0]!.id, patch: { dead: true } });
		act({ type: 'change', id: of(sergeant)[0]!.id, patch: { incapacitated: true } });
		return { db, don, sergeant, id, act, of };
	}
	it('is offered only when it is over, and tells the GM all of it', () => {
		const { db, don, id, act } = fought(false);
		expect(status(() => fromFight(db, gm, id))).toBe(400);
		act({ type: 'end' });
		const entry = fromFight(db, gm, id);
		expect(entry.title).toBe('Secret ambush');
		expect(entry.gmNotes).toMatch(/^Heroes: .*Wulf.*\.$/m);
		expect(entry.gmNotes).toMatch(/^Foes: .* × 3, .*\.$/m);
		expect(entry.gmNotes).toMatch(/^Dead or Incapacitated: .*, .*\.$/m);
		expect(entry.gmNotes).toContain('Rounds fought: 1.');
		expect(entry.links.map((l) => [l.kind, l.id])).toEqual([
			['character', don],
			['fight', id]
		]);
		// Nobody was shown, so nobody is named in the words for players.
		expect(entry.text).toMatch(/^.*Wulf.* fought\.$/);
		// Nothing is written until the GM saves it.
		expect(listLog(db, gm)).toEqual([]);
	});
	it('names to players only whom they were shown, as they know them', () => {
		const { db, sergeant, id, act, of } = fought(true);
		const name = of(sergeant)[0]!.profile.name;
		act({ type: 'end' });
		const { text, gmNotes } = fromFight(db, gm, id);
		expect(text).toContain('Gray coat');
		expect(text).not.toContain(name);
		expect(text).not.toMatch(/Covenant/i);
		expect(gmNotes).toContain(name);
	});
	it('counts the ammunition of those whose rounds are kept', () => {
		const { db, don, id, act, of } = fought(false);
		const c = of(don)[0]!;
		const gun = c.profile.gear.guns[0]!;
		act({
			type: 'change',
			id: c.id,
			patch: { guns: { [gun.key]: { loaded: gun.capacity - 2 } } }
		});
		act({ type: 'end' });
		expect(fromFight(db, gm, id).gmNotes).toMatch(/Ammunition spent: .*Wulf, 2 rounds of /);
	});
	it('keeps its entry when its record is deleted', () => {
		const { db, id, act } = fought(false);
		act({ type: 'end' });
		const { title, links } = fromFight(db, gm, id);
		const entry = write(db, title, { links });
		expect(logOf(db, gm, { kind: 'fight', id })).toHaveLength(1);
		deleteFight(db, gm, id);
		expect(getLogEntry(db, gm, entry).links.map((l) => l.kind)).toEqual(['character']);
	});
});

describe('migration 17', () => {
	it('leaves an older database as it was', () => {
		const db = open(16);
		createCharacter(db, will, blankCharacter('Ash'));
		createEntry(db, gm, { kind: 'place', name: 'Mill' });
		const old = () =>
			JSON.stringify(
				['characters', 'character_versions', 'users', 'world_entries', 'settings'].map((t) =>
					db.prepare(`SELECT * FROM ${t}`).all()
				)
			);
		const before = old();
		migrate(db);
		expect(old()).toBe(before);
		expect(listLog(db, gm)).toEqual([]);
		expect(listWorld(db, gm)).toHaveLength(1);
	});
});

describe('going back on what was written', () => {
	it('keeps what an entry said before each change, and puts it back', () => {
		const db = running();
		const place = createEntry(db, gm, { kind: 'place', name: 'The mill' });
		const entry: LogInput = {
			date: '2046-11-05',
			title: 'First',
			text: 'one',
			gmNotes: 'note',
			shared: true,
			links: [{ kind: 'entry', id: place }]
		};
		const id = writeLog(db, gm, entry);
		const first = getLogEntry(db, gm, id);
		saveLog(db, gm, id, 1, { ...entry, title: 'Second', text: 'two', gmNotes: '', links: [] });
		shareLog(db, gm, id, false);
		expect(logVersions(db, gm, id)).toMatchObject([{ revision: 1, title: 'First', text: 'one' }]);
		const now = getLogEntry(db, gm, id).revision;
		expect(status(() => putBackLog(db, gm, id, now - 1, 1))).toBe(409);
		putBackLog(db, gm, id, now, 1);
		// Its words, notes and links are back; it is not shown to players again by that.
		expect(getLogEntry(db, gm, id)).toMatchObject({
			title: 'First',
			text: 'one',
			gmNotes: 'note',
			shared: false,
			links: first.links
		});
		expect(logVersions(db, gm, id).map((v) => v.title)).toEqual(['Second', 'First']);
		expect(status(() => putBackLog(db, gm, id, now + 1, 99))).toBe(404);
	});
	it('puts back an entry whose place has been removed, without the place', () => {
		const db = running();
		const place = createEntry(db, gm, { kind: 'place', name: 'The mill' });
		const entry: LogInput = {
			date: '2046-11-05',
			title: 'First',
			links: [{ kind: 'entry', id: place }]
		};
		const id = writeLog(db, gm, entry);
		saveLog(db, gm, id, 1, { ...entry, title: 'Second', links: [] });
		removeEntry(db, gm, place);
		putBackLog(db, gm, id, 2, 1);
		expect(getLogEntry(db, gm, id)).toMatchObject({ title: 'First', links: [] });
	});
	it('deletes for good only what was removed first, with all it said before', () => {
		const db = running();
		const write = (title: string) => writeLog(db, gm, { date: '2046-11-05', title });
		const [a, b, c] = [write('a'), write('b'), write('c')];
		saveLog(db, gm, a, 1, { date: '2046-11-05', title: 'aa' });
		expect(status(() => purgeLog(db, gm, a))).toBe(404);
		removeLog(db, gm, a);
		removeLog(db, gm, b);
		expect(status(() => purgeLog(db, will, a))).toBe(403);
		purgeLog(db, gm, a);
		expect(listRemovedLog(db, gm).map((r) => r.id)).toEqual([b]);
		expect(db.prepare('SELECT COUNT(*) AS n FROM log_versions').get()).toMatchObject({ n: 0 });
		purgeLog(db, gm);
		expect(listRemovedLog(db, gm)).toEqual([]);
		expect(listLog(db, gm).map((e) => e.id)).toEqual([c]);
	});
});
