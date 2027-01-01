import { randomUUID } from 'node:crypto';
import { fightRecord, isDate, isTime } from '@sw-char/engine';
import { z } from 'zod';
import type { SessionUser } from './auth.ts';
import { getCalendar, type Calendar } from './calendar.ts';
import { CharacterError, getCharacter, gmOnly, isGm, listCharacters } from './characters.ts';
import { transaction, type Db } from './db.ts';
import { getFight, stepsOf } from './fights.ts';
import { getEntry, seenWorld } from './world.ts';

/**
 * The campaign's log, kept by the GM under the dates of the game. Each entry is the GM's until it
 * is shared, and what players get is made in one place, `seenLog`: shared entries that the clock
 * has reached, with the names of what each is about only where they may see the thing itself. So
 * an entry can be written and shared ahead of time.
 */
export type About = 'character' | 'entry' | 'fight';
export interface Ref {
	kind: About;
	id: string;
}
export interface LogLink extends Ref {
	name: string;
}
/** What players have of an entry, and the GM too. */
export interface SeenLogEntry {
	id: string;
	date: string;
	time?: string;
	title: string;
	text: string;
	links: LogLink[];
}
export interface LogEntry extends SeenLogEntry {
	gmNotes: string;
	shared: boolean;
	/** Shared, and the calendar open, and its time come. */
	seen: boolean;
	revision: number;
}

const text = (max: number, what: string) =>
	z
		.string()
		.transform((s) => s.replace(/\r\n?/g, '\n').trim())
		.pipe(z.string().max(max, `That is too long: ${what}.`));
const LogInput = z.object({
	date: z.string().refine(isDate, 'Give a date from 1900 to 2199.'),
	/** Left out, it is an entry for the whole day. */
	time: z.string().refine(isTime, 'Give a time of day, or none.').optional(),
	title: text(160, 'the title').pipe(z.string().min(1, 'Give it a title.')),
	text: text(20_000, 'the words').default(''),
	gmNotes: text(60_000, 'your notes').default(''),
	shared: z.boolean().default(false),
	links: z
		.array(z.object({ kind: z.enum(['character', 'entry', 'fight']), id: z.string() }))
		.max(60, 'That is too much for one entry to be about.')
		.default([])
});
export type LogInput = z.input<typeof LogInput>;

interface Row {
	id: string;
	date: string;
	time: string | null;
	title: string;
	text: string;
	gm_notes: string;
	shared: number;
	revision: number;
}
interface LinkRow {
	log_id: string;
	kind: About;
	id: string;
	name: string;
}

// ---- reading -----------------------------------------------------------------------------

/** What to look for: some days, one thing it is about, or words. */
export interface Filter {
	from?: string;
	to?: string;
	about?: Ref;
	words?: string;
}

const COLUMN = { character: 'character_id', entry: 'entry_id', fight: 'fight_id' } as const;

/** In the order things happened; what is for a whole day stands first in it. */
function rows(db: Db, { from, to, about }: Filter): Row[] {
	const where = [
		'deleted_at IS NULL',
		...(from ? ['date >= :from'] : []),
		...(to ? ['date <= :to'] : []),
		...(about ? [`id IN (SELECT log_id FROM log_links WHERE ${COLUMN[about.kind]} = :about)`] : [])
	];
	return db
		.prepare(
			`SELECT * FROM log_entries WHERE ${where.join(' AND ')}
			 ORDER BY date, COALESCE(time, ''), rowid`
		)
		.all({
			...(from ? { from } : {}),
			...(to ? { to } : {}),
			...(about ? { about: about.id } : {})
		}) as unknown as Row[];
}
/** What each entry is about, but for what has been removed since. */
function linksOf(db: Db): Map<string, LogLink[]> {
	const all = db
		.prepare(
			`SELECT l.log_id, 'character' AS kind, c.id, c.name FROM log_links l
			 JOIN characters c ON c.id = l.character_id WHERE c.deleted_at IS NULL
			 UNION ALL SELECT l.log_id, 'entry', w.id, w.name FROM log_links l
			 JOIN world_entries w ON w.id = l.entry_id WHERE w.deleted_at IS NULL
			 UNION ALL SELECT l.log_id, 'fight', f.id, f.name FROM log_links l
			 JOIN fights f ON f.id = l.fight_id
			 ORDER BY 2, 4 COLLATE NOCASE, 3`
		)
		.all() as unknown as LinkRow[];
	const out = new Map<string, LogLink[]>();
	for (const { log_id, kind, id, name } of all)
		out.set(log_id, [...(out.get(log_id) ?? []), { kind, id, name }]);
	return out;
}

const common = (r: Row) => ({
	id: r.id,
	date: r.date,
	...(r.time === null ? {} : { time: r.time }),
	title: r.title,
	text: r.text
});
const has = (words: string | undefined, ...texts: string[]) =>
	!words || texts.some((t) => t.toLowerCase().includes(words.toLowerCase()));

/** The clock has come to it. One for the whole day is there from the day's start. */
const reached = (r: Row, c: Calendar) =>
	r.date < c.date || (r.date === c.date && (r.time ?? '') <= c.time);

export function listLog(db: Db, user: SessionUser, filter: Filter = {}): LogEntry[] {
	gmOnly(user);
	const calendar = getCalendar(db, user);
	const links = linksOf(db);
	return rows(db, filter)
		.map((r) => ({
			...common(r),
			links: links.get(r.id) ?? [],
			gmNotes: r.gm_notes,
			shared: r.shared === 1,
			seen: r.shared === 1 && Boolean(calendar?.shared) && reached(r, calendar!),
			revision: r.revision
		}))
		.filter((e) => has(filter.words, e.title, e.text, e.gmNotes, ...e.links.map((l) => l.name)));
}

/** Built field by field, so that nothing new in an entry reaches players until it is added here. */
export function seenLog(db: Db, player: SessionUser, filter: Filter = {}): SeenLogEntry[] {
	const calendar = getCalendar(db, { ...player, role: 'player' });
	if (!calendar) return [];
	const theirs = rows(db, filter).filter((r) => r.shared === 1 && reached(r, calendar));
	if (!theirs.length) return [];
	const links = linksOf(db);
	const may = {
		character: new Set(listCharacters(db, player).map((c) => c.id)),
		entry: new Set(seenWorld(db).map((e) => e.id)),
		// Fights are the GM's.
		fight: new Set<string>()
	};
	return theirs
		.map((r) => ({
			id: r.id,
			date: r.date,
			...(r.time === null ? {} : { time: r.time }),
			title: r.title,
			text: r.text,
			links: (links.get(r.id) ?? [])
				.filter((l) => may[l.kind].has(l.id))
				.map((l) => ({ kind: l.kind, id: l.id, name: l.name }))
		}))
		.filter((e) => {
			// Looking under something they may not see must not show that it is in the log.
			const { about } = filter;
			return (
				has(filter.words, e.title, e.text, ...e.links.map((l) => l.name)) &&
				(!about || e.links.some((l) => l.kind === about.kind && l.id === about.id))
			);
		});
}

export type LogLine = Pick<SeenLogEntry, 'id' | 'date' | 'time' | 'title'>;
/** For a page about one thing: its entries, as the reader may have them. */
export const logOf = (db: Db, user: SessionUser, about: Ref): LogLine[] =>
	(isGm(user) ? listLog : seenLog)(db, user, { about }).map(({ id, date, time, title }) => ({
		id,
		date,
		...(time ? { time } : {}),
		title
	}));

const missing = () => new CharacterError(404, 'No such log entry.');
export function getLogEntry(db: Db, user: SessionUser, id: string): LogEntry {
	const entry = listLog(db, user).find((e) => e.id === id);
	if (!entry) throw missing();
	return entry;
}

// ---- writing -------------------------------------------------------------------------------

type Parsed = z.output<typeof LogInput>;
function parse(input: unknown): Parsed {
	const parsed = LogInput.safeParse(input);
	if (!parsed.success) throw new CharacterError(400, parsed.error.issues[0]!.message);
	return parsed.data;
}
/** `kept` are links it has already, whose other end may have been removed meanwhile. */
function putLinks(db: Db, user: SessionUser, id: string, links: Ref[], kept: Ref[] = []): void {
	const had = new Set(kept.map((l) => `${l.kind} ${l.id}`));
	db.prepare('DELETE FROM log_links WHERE log_id = ?').run(id);
	for (const [key, l] of new Map(links.map((x) => [`${x.kind} ${x.id}`, x]))) {
		if (!had.has(key)) {
			if (l.kind === 'character') getCharacter(db, user, l.id);
			else if (l.kind === 'entry') getEntry(db, user, l.id);
			else getFight(db, user, l.id);
		}
		db.prepare(`INSERT INTO log_links (log_id, ${COLUMN[l.kind]}) VALUES (?, ?)`).run(id, l.id);
	}
}
function savedLinks(db: Db, id: string): Ref[] {
	return (
		db
			.prepare(
				`SELECT CASE WHEN character_id IS NOT NULL THEN 'character'
					WHEN entry_id IS NOT NULL THEN 'entry' ELSE 'fight' END AS kind,
				 COALESCE(character_id, entry_id, fight_id) AS id FROM log_links WHERE log_id = ?`
			)
			.all(id) as unknown as Ref[]
	).map((r) => ({ kind: r.kind, id: r.id }));
}

export function writeLog(db: Db, user: SessionUser, input: LogInput): string {
	return transaction(db, () => insertLog(db, user, input));
}
/** The same, inside a transaction that does more. */
export function insertLog(db: Db, user: SessionUser, input: LogInput): string {
	gmOnly(user);
	const e = parse(input);
	const id = randomUUID();
	const now = Date.now();
	db.prepare(
		`INSERT INTO log_entries (id, date, time, title, text, gm_notes, shared, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(id, e.date, e.time ?? null, e.title, e.text, e.gmNotes, e.shared ? 1 : 0, now, now);
	putLinks(db, user, id, e.links);
	return id;
}

/** Remember what it said, so that it can be put back. */
function keep(db: Db, was: LogEntry, links: Ref[]): void {
	const { date, time, title, text, gmNotes, shared } = was;
	const saved: LogInput = { date, ...(time ? { time } : {}), title, text, gmNotes, shared, links };
	db.prepare('INSERT INTO log_versions (log_id, revision, saved, at) VALUES (?, ?, ?, ?)').run(
		was.id,
		was.revision,
		JSON.stringify(saved),
		Date.now()
	);
}
/** What an entry said before each change to it, the newest first. */
export function logVersions(
	db: Db,
	user: SessionUser,
	id: string
): { revision: number; at: number; date: string; time?: string; title: string; text: string }[] {
	getLogEntry(db, user, id);
	const rows = db
		.prepare('SELECT revision, saved, at FROM log_versions WHERE log_id = ? ORDER BY revision DESC')
		.all(id) as unknown as { revision: number; saved: string; at: number }[];
	return rows.map(({ revision, saved, at }) => {
		const { date, time, title, text } = parse(JSON.parse(saved));
		return { revision, at, date, ...(time ? { time } : {}), title, text };
	});
}
/**
 * Make an entry say what it said at `revision`. What it says now is kept too. Whether players have
 * it stays as it is: putting back old words does not show them.
 */
export function putBackLog(
	db: Db,
	user: SessionUser,
	id: string,
	base: number,
	revision: number
): void {
	const now = getLogEntry(db, user, id);
	const row = db
		.prepare('SELECT saved FROM log_versions WHERE log_id = ? AND revision = ?')
		.get(id, revision) as { saved: string } | undefined;
	if (!row) throw new CharacterError(404, 'That is no longer kept.');
	const was = parse(JSON.parse(row.saved));
	// What has been removed since cannot be named again.
	const links = was.links.filter((l) => {
		try {
			if (l.kind === 'character') getCharacter(db, user, l.id);
			else if (l.kind === 'entry') getEntry(db, user, l.id);
			else getFight(db, user, l.id);
			return true;
		} catch (err) {
			if (err instanceof CharacterError) return false;
			throw err;
		}
	});
	saveLog(db, user, id, base, { ...was, shared: now.shared, links });
}

/** Save over the entry as it was at `base`. */
export function saveLog(
	db: Db,
	user: SessionUser,
	id: string,
	base: number,
	input: LogInput
): void {
	const e = parse(input);
	transaction(db, () => {
		const was = getLogEntry(db, user, id);
		if (was.revision !== base)
			throw new CharacterError(
				409,
				'This was changed in another window since you opened it. Copy your words, then load the page again.'
			);
		// Links to what has been removed are not on the form. They stay, in case it comes back.
		const all = savedLinks(db, id);
		const gone = all.filter((l) => !was.links.some((x) => x.kind === l.kind && x.id === l.id));
		keep(db, was, all);
		db.prepare(
			`UPDATE log_entries SET date = ?, time = ?, title = ?, text = ?, gm_notes = ?, shared = ?,
			 revision = revision + 1, updated_at = ? WHERE id = ?`
		).run(e.date, e.time ?? null, e.title, e.text, e.gmNotes, e.shared ? 1 : 0, Date.now(), id);
		putLinks(db, user, id, [...e.links, ...gone], all);
	});
}

export function shareLog(db: Db, user: SessionUser, id: string, on: boolean): void {
	getLogEntry(db, user, id);
	db.prepare('UPDATE log_entries SET shared = ?, revision = revision + 1 WHERE id = ?').run(
		on ? 1 : 0,
		id
	);
}
/** Take an entry away. The GM can bring it back. */
export function removeLog(db: Db, user: SessionUser, id: string): void {
	getLogEntry(db, user, id);
	db.prepare('UPDATE log_entries SET deleted_at = ? WHERE id = ?').run(Date.now(), id);
}
export function listRemovedLog(
	db: Db,
	user: SessionUser
): { id: string; date: string; title: string }[] {
	gmOnly(user);
	return (
		db
			.prepare(
				'SELECT id, date, title FROM log_entries WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC'
			)
			.all() as unknown as { id: string; date: string; title: string }[]
	).map((r) => ({ ...r }));
}
/** It comes back unshared. */
export function unremoveLog(db: Db, user: SessionUser, id: string): void {
	gmOnly(user);
	const { changes } = db
		.prepare(
			'UPDATE log_entries SET deleted_at = NULL, shared = 0 WHERE id = ? AND deleted_at IS NOT NULL'
		)
		.run(id);
	if (!changes) throw missing();
}

/** Delete a removed entry for good, or every removed entry. There is no way back from this. */
export function purgeLog(db: Db, user: SessionUser, id?: string): void {
	gmOnly(user);
	const { changes } = db
		.prepare('DELETE FROM log_entries WHERE deleted_at IS NOT NULL AND (:id IS NULL OR id = :id)')
		.run({ id: id ?? null });
	if (!changes) throw missing();
}

// ---- a fight --------------------------------------------------------------------------------

/**
 * An entry for a fight that is over, for the GM to look over and save. Nothing is written by this.
 * The whole of it goes in the GM's notes; the words for players name only whom they were shown.
 */
export function fromFight(
	db: Db,
	user: SessionUser,
	id: string
): { title: string; text: string; gmNotes: string; links: LogLink[] } {
	const { name, fight } = getFight(db, user, id);
	if (!fight.ended) throw new CharacterError(400, 'End the fight before you write it in the log.');
	const record = fightRecord(stepsOf(db, id).map((s) => s.step));
	const pcs = new Map(listCharacters(db, user).map((c) => [c.id, c.doc.name]));
	return {
		title: name,
		text: record.known,
		gmNotes: record.lines.join('\n'),
		links: [
			...record.pcs.flatMap((pc): LogLink[] => {
				const known = pcs.get(pc);
				return known === undefined ? [] : [{ kind: 'character', id: pc, name: known }];
			}),
			{ kind: 'fight', id, name }
		]
	};
}
