import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { isLinkKind, isMutual, LINKS, type EntryKind, type LinkKind } from '../world.ts';
import type { SessionUser } from './auth.ts';
import { CharacterError, getCharacter, gmOnly, isGm, listCharacters } from './characters.ts';
import { transaction, type Db } from './db.ts';
import { createFight } from './fights.ts';
import { createGroup, setMember } from './groups.ts';

/**
 * The campaign's places and organizations. All of an entry is the GM's until it is shared, and
 * then only the entry: each figure, link and character in it is shared by itself, and the GM's
 * notes never are. What players get is made in one place, `seenWorld` and `seenEntry`.
 */
export interface Fact {
	label: string;
	value: string;
	shared: boolean;
}
export interface Entry {
	id: string;
	kind: EntryKind;
	type: string;
	parentId?: string;
	name: string;
	description: string;
	gmNotes: string;
	facts: Fact[];
	shared: boolean;
	revision: number;
	key?: string;
}

const text = (max: number) =>
	z
		.string()
		.transform((s) => s.replace(/\r\n?/g, '\n').trim())
		.pipe(z.string().max(max));
/** The words of an entry, whether typed in or from a file. */
export const Words = {
	kind: z.enum(['place', 'organization']),
	type: text(60),
	name: text(120).pipe(z.string().min(1, 'Give it a name.')),
	description: text(20_000),
	gmNotes: text(60_000),
	label: text(60).pipe(z.string().min(1, 'Give each figure a name.')),
	value: text(300)
};
const EntryInput = z.object({
	kind: Words.kind,
	type: Words.type.default(''),
	parentId: z.string().optional(),
	name: Words.name,
	description: Words.description.default(''),
	gmNotes: Words.gmNotes.default(''),
	facts: z
		.array(z.object({ label: Words.label, value: Words.value, shared: z.boolean() }))
		.max(60)
		.default([])
});
export type EntryInput = z.input<typeof EntryInput>;

function parse(input: unknown): z.output<typeof EntryInput> {
	const read = EntryInput.safeParse(input);
	if (read.success) return read.data;
	const i = read.error.issues[0]!;
	throw new CharacterError(
		400,
		i.code === 'too_big' ? `That is too long: ${i.path.join(' ')}.` : i.message
	);
}

const MAX_COUNT = 999;

// ---- the GM's view ------------------------------------------------------------

interface Row {
	id: string;
	kind: EntryKind;
	type: string;
	parent_id: string | null;
	name: string;
	description: string;
	gm_notes: string;
	facts: string;
	shared: number;
	revision: number;
	key: string | null;
}
const toEntry = (r: Row): Entry => ({
	id: r.id,
	kind: r.kind,
	type: r.type,
	...(r.parent_id ? { parentId: r.parent_id } : {}),
	name: r.name,
	description: r.description,
	gmNotes: r.gm_notes,
	facts: JSON.parse(r.facts) as Fact[],
	shared: r.shared === 1,
	revision: r.revision,
	...(r.key ? { key: r.key } : {})
});

function entries(db: Db): Entry[] {
	const rows = db
		.prepare(
			'SELECT * FROM world_entries WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE, id'
		)
		.all() as unknown as Row[];
	return rows.map(toEntry);
}

export function listWorld(db: Db, user: SessionUser): Entry[] {
	gmOnly(user);
	return entries(db);
}

const missing = () => new CharacterError(404, 'No such place or organization.');

export function getEntry(db: Db, user: SessionUser, id: string): Entry {
	gmOnly(user);
	const row = db
		.prepare('SELECT * FROM world_entries WHERE id = ? AND deleted_at IS NULL')
		.get(id) as unknown as Row | undefined;
	if (!row) throw missing();
	return toEntry(row);
}

interface LinkRow {
	from_id: string;
	to_id: string;
	kind: LinkKind;
	note: string;
	shared: number;
}
export interface Link {
	from: string;
	to: string;
	kind: LinkKind;
	/** The entry at the other end. */
	id: string;
	/** How this one stands to it, in words. */
	words: string;
	/** The GM's own; players see only the words. */
	note: string;
	shared: boolean;
}

/** Links from an entry and to it, but for those with an entry that has been removed. */
function linksOf(db: Db, id: string): Link[] {
	const rows = db
		.prepare(
			`SELECT l.* FROM entry_links l
			 JOIN world_entries o ON o.id = CASE l.from_id WHEN :id THEN l.to_id ELSE l.from_id END
			 WHERE :id IN (l.from_id, l.to_id) AND o.deleted_at IS NULL
			 ORDER BY o.name COLLATE NOCASE, l.kind`
		)
		.all({ id }) as unknown as LinkRow[];
	return rows.map((r) => ({
		from: r.from_id,
		to: r.to_id,
		kind: r.kind,
		id: r.from_id === id ? r.to_id : r.from_id,
		words: LINKS[r.kind][r.from_id === id ? 0 : 1],
		note: r.note,
		shared: r.shared === 1
	}));
}
export function listLinks(db: Db, user: SessionUser, id: string): Link[] {
	gmOnly(user);
	return linksOf(db, id);
}

interface PersonRow {
	id: string;
	name: string;
	kind: 'pc' | 'npc' | 'monster';
	theirs: number;
	role: string;
	count: number;
	shared: number;
}
/** `theirs`: it is a player's own, so whether other players hear of it is that player's to say. */
function peopleOf(db: Db, id: string): PersonRow[] {
	return db
		.prepare(
			`SELECT c.id, c.name, c.kind, u.role = 'player' AS theirs, e.role, e.count, e.shared
			 FROM entry_characters e JOIN characters c ON c.id = e.character_id
			 JOIN users u ON u.id = c.owner_id
			 WHERE e.entry_id = ? AND c.deleted_at IS NULL ORDER BY c.name COLLATE NOCASE, c.id`
		)
		.all(id) as unknown as PersonRow[];
}
export interface Person {
	id: string;
	name: string;
	pc: boolean;
	theirs: boolean;
	role: string;
	count: number;
	shared: boolean;
}
export function listPeople(db: Db, user: SessionUser, id: string): Person[] {
	gmOnly(user);
	return peopleOf(db, id).map((p) => ({
		id: p.id,
		name: p.name,
		pc: p.kind === 'pc',
		theirs: p.theirs === 1,
		role: p.role,
		count: p.count,
		shared: p.shared === 1
	}));
}

// ---- what players see ---------------------------------------------------------

/** A player with no characters, for the GM to look through the eyes of. */
export const ANY_PLAYER: SessionUser = {
	id: '',
	username: '',
	displayName: 'A player',
	role: 'player'
};

export interface SeenNode {
	id: string;
	kind: EntryKind;
	type: string;
	name: string;
	/** Only where the players know that one, too. */
	parentId?: string;
}
export interface SeenEntry extends SeenNode {
	description: string;
	facts: { label: string; value: string }[];
	parent?: { id: string; name: string };
	within: { id: string; name: string }[];
	links: { words: string; id: string; name: string }[];
	people: { name: string; role: string; count: number; sheet?: string }[];
}

/** Built field by field, so that nothing new in an entry reaches players until it is added here. */
function node(e: Entry, known: Map<string, Entry>): SeenNode {
	return {
		id: e.id,
		kind: e.kind,
		type: e.type,
		name: e.name,
		...(e.parentId && known.has(e.parentId) ? { parentId: e.parentId } : {})
	};
}
const knownTo = (db: Db) => new Map(entries(db).flatMap((e) => (e.shared ? [[e.id, e]] : [])));

export function seenWorld(db: Db): (SeenNode & { description: string })[] {
	const known = knownTo(db);
	return [...known.values()].map((e) => ({ ...node(e, known), description: e.description }));
}

/** One the players have not been told of is reported as missing. */
export function seenEntry(db: Db, player: SessionUser, id: string): SeenEntry {
	const known = knownTo(db);
	const e = known.get(id);
	if (!e) throw missing();
	const parent = e.parentId ? known.get(e.parentId) : undefined;
	const people = peopleOf(db, id).filter((p) => p.shared === 1);
	const sheets = new Set(people.length ? listCharacters(db, player).map((c) => c.id) : []);
	return {
		...node(e, known),
		description: e.description,
		facts: e.facts.filter((f) => f.shared).map((f) => ({ label: f.label, value: f.value })),
		...(parent ? { parent: { id: parent.id, name: parent.name } } : {}),
		within: [...known.values()]
			.filter((x) => x.parentId === id)
			.map((x) => ({ id: x.id, name: x.name })),
		links: linksOf(db, id).flatMap((l) => {
			const other = known.get(l.id);
			return l.shared && other ? [{ words: l.words, id: other.id, name: other.name }] : [];
		}),
		people: people.flatMap((p) => {
			const sheet = sheets.has(p.id);
			// A player's own character is named to the others only while it is shared with them.
			if (p.theirs && !sheet) return [];
			return [{ name: p.name, role: p.role, count: p.count, ...(sheet ? { sheet: p.id } : {}) }];
		})
	};
}

/** Where a character belongs: all of it for the GM, what has been shared for anyone else. */
export function entriesOf(
	db: Db,
	user: SessionUser,
	characterId: string
): { id: string; name: string; role: string }[] {
	return (
		db
			.prepare(
				`SELECT w.id, w.name, e.role FROM entry_characters e
				 JOIN world_entries w ON w.id = e.entry_id
				 WHERE e.character_id = :character AND w.deleted_at IS NULL
					AND (:gm = 1 OR (w.shared = 1 AND e.shared = 1))
				 ORDER BY w.name COLLATE NOCASE, w.id`
			)
			.all({ character: characterId, gm: isGm(user) ? 1 : 0 }) as unknown as {
			id: string;
			name: string;
			role: string;
		}[]
	).map((r) => ({ ...r }));
}

// ---- writing --------------------------------------------------------------------

/** An entry lies in another of its own kind, and never in itself, however far down. */
export function checkParent(db: Db, id: string, kind: EntryKind, parentId?: string): void {
	const at = db.prepare('SELECT kind, parent_id FROM world_entries WHERE id = ?');
	const passed = new Set([id]);
	for (let up = parentId, first = true; up; first = false) {
		if (passed.has(up)) throw new CharacterError(400, 'It cannot be part of itself.');
		passed.add(up);
		const row = at.get(up) as { kind: EntryKind; parent_id: string | null } | undefined;
		if (!row) throw missing();
		if (first && row.kind !== kind)
			throw new CharacterError(
				400,
				'A place lies in a place, and an organization in an organization. Use a link for the rest.'
			);
		up = row.parent_id ?? undefined;
	}
}

export function createEntry(db: Db, user: SessionUser, input: EntryInput): string {
	gmOnly(user);
	const e = parse(input);
	const id = randomUUID();
	checkParent(db, id, e.kind, e.parentId);
	db.prepare(
		`INSERT INTO world_entries (id, kind, type, parent_id, name, description, gm_notes, facts, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(
		id,
		e.kind,
		e.type,
		e.parentId ?? null,
		e.name,
		e.description,
		e.gmNotes,
		JSON.stringify(e.facts),
		Date.now()
	);
	return id;
}

/** Save over the entry as it was at `base`. Whether players see it is not changed by this. */
export function saveEntry(
	db: Db,
	user: SessionUser,
	id: string,
	base: number,
	input: EntryInput
): void {
	const e = parse(input);
	transaction(db, () => {
		const was = getEntry(db, user, id);
		if (was.revision !== base)
			throw new CharacterError(
				409,
				'This was changed in another window since you opened it. Copy your words, then load the page again.'
			);
		if (was.kind !== e.kind)
			throw new CharacterError(400, 'A place and an organization cannot change places.');
		if (e.parentId !== was.parentId) checkParent(db, id, e.kind, e.parentId);
		db.prepare(
			`UPDATE world_entries SET type = ?, parent_id = ?, name = ?, description = ?, gm_notes = ?,
			 facts = ?, revision = revision + 1, updated_at = ? WHERE id = ?`
		).run(
			e.type,
			e.parentId ?? null,
			e.name,
			e.description,
			e.gmNotes,
			JSON.stringify(e.facts),
			Date.now(),
			id
		);
	});
}

export function shareEntry(db: Db, user: SessionUser, id: string, on: boolean): void {
	getEntry(db, user, id);
	db.prepare('UPDATE world_entries SET shared = ? WHERE id = ?').run(on ? 1 : 0, id);
}

/** An entry and all that lies in it, however far down. */
export function branchOf(db: Db, user: SessionUser, id: string): Entry[] {
	const top = getEntry(db, user, id);
	const all = entries(db);
	const branch = [top];
	for (const e of branch) branch.push(...all.filter((x) => x.parentId === e.id));
	return branch;
}

/**
 * Share or hide several at once, and nothing else about them: figures, links and people keep their
 * own marks. One that has been removed since is passed over, for it must come back unshared.
 */
export function shareEntries(
	db: Db,
	user: SessionUser,
	changes: { id: string; on: boolean }[]
): void {
	gmOnly(user);
	const put = db.prepare('UPDATE world_entries SET shared = ? WHERE id = ? AND deleted_at IS NULL');
	transaction(db, () => {
		for (const c of changes) put.run(c.on ? 1 : 0, c.id);
	});
}

/** Take an entry away. The GM can bring it back, with its links and characters. */
export function removeEntry(db: Db, user: SessionUser, id: string): void {
	getEntry(db, user, id);
	db.prepare('UPDATE world_entries SET deleted_at = ? WHERE id = ?').run(Date.now(), id);
}
export function listRemovedEntries(db: Db, user: SessionUser): { id: string; name: string }[] {
	gmOnly(user);
	return (
		db
			.prepare(
				'SELECT id, name FROM world_entries WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC'
			)
			.all() as unknown as { id: string; name: string }[]
	).map((r) => ({ ...r }));
}
/** It comes back unshared, since much may have changed since players last saw it. */
export function unremoveEntry(db: Db, user: SessionUser, id: string): void {
	gmOnly(user);
	db.prepare(
		'UPDATE world_entries SET deleted_at = NULL, shared = 0 WHERE id = ? AND deleted_at IS NOT NULL'
	).run(id);
}

export function linkKind(kind: string): LinkKind {
	if (!isLinkKind(kind)) throw new CharacterError(400, 'Choose how they stand to each other.');
	return kind;
}

/** Which way round the link between two entries is kept, if there is one. */
export function findLink(
	db: Db,
	from: string,
	to: string,
	kind: LinkKind
): [string, string] | undefined {
	const row = db
		.prepare(
			`SELECT from_id, to_id FROM entry_links WHERE kind = :kind AND
			 ((from_id = :from AND to_id = :to) OR (:mutual = 1 AND from_id = :to AND to_id = :from))`
		)
		.get({ kind, from, to, mutual: isMutual(kind) ? 1 : 0 }) as
		{ from_id: string; to_id: string } | undefined;
	return row && [row.from_id, row.to_id];
}

export function addLink(
	db: Db,
	user: SessionUser,
	from: string,
	to: string,
	kind: string,
	note = ''
): void {
	getEntry(db, user, from);
	getEntry(db, user, to);
	const k = linkKind(kind);
	if (from === to) throw new CharacterError(400, 'Choose another place or organization.');
	if (findLink(db, from, to, k)) throw new CharacterError(400, 'They are linked so already.');
	db.prepare('INSERT INTO entry_links (from_id, to_id, kind, note) VALUES (?, ?, ?, ?)').run(
		from,
		to,
		k,
		note.trim().slice(0, 300)
	);
}
export function shareLink(
	db: Db,
	user: SessionUser,
	from: string,
	to: string,
	kind: string,
	on: boolean
): void {
	gmOnly(user);
	db.prepare('UPDATE entry_links SET shared = ? WHERE from_id = ? AND to_id = ? AND kind = ?').run(
		on ? 1 : 0,
		from,
		to,
		kind
	);
}
export function removeLink(
	db: Db,
	user: SessionUser,
	from: string,
	to: string,
	kind: string
): void {
	gmOnly(user);
	db.prepare('DELETE FROM entry_links WHERE from_id = ? AND to_id = ? AND kind = ?').run(
		from,
		to,
		kind
	);
}

/** Put a character in an entry, or change its role there or how many there are; 0 takes it out. */
export function setPerson(
	db: Db,
	user: SessionUser,
	id: string,
	characterId: string,
	count: number,
	role = ''
): void {
	getEntry(db, user, id);
	if (!Number.isInteger(count) || count < 0 || count > MAX_COUNT)
		throw new CharacterError(400, `Give a number from 0 to ${MAX_COUNT}.`);
	if (count === 0) {
		db.prepare('DELETE FROM entry_characters WHERE entry_id = ? AND character_id = ?').run(
			id,
			characterId
		);
		return;
	}
	const { doc } = getCharacter(db, user, characterId);
	if (doc.kind === 'pc' && count > 1)
		throw new CharacterError(400, `There is only one ${doc.name}.`);
	db.prepare(
		`INSERT INTO entry_characters (entry_id, character_id, role, count) VALUES (?, ?, ?, ?)
		 ON CONFLICT (entry_id, character_id) DO UPDATE SET role = excluded.role, count = excluded.count`
	).run(id, characterId, role.trim().slice(0, 120), count);
}
export function sharePerson(
	db: Db,
	user: SessionUser,
	id: string,
	characterId: string,
	on: boolean
): void {
	gmOnly(user);
	db.prepare('UPDATE entry_characters SET shared = ? WHERE entry_id = ? AND character_id = ?').run(
		on ? 1 : 0,
		id,
		characterId
	);
}

// ---- a group or a fight from an entry -------------------------------------------

interface Gathered {
	characterId: string;
	count: number;
}
function gathered(db: Db, user: SessionUser, id: string, who: Gathered[]): Entry {
	const entry = getEntry(db, user, id);
	if (!who.length) throw new CharacterError(400, 'Tick who is to be in it.');
	const here = new Set(peopleOf(db, id).map((p) => p.id));
	if (who.some((w) => !here.has(w.characterId)))
		throw new CharacterError(400, 'Somebody ticked is no longer here. Load the page again.');
	return entry;
}

export function groupFrom(db: Db, user: SessionUser, id: string, who: Gathered[]): string {
	const entry = gathered(db, user, id, who);
	if (who.some((w) => w.count < 1)) throw new CharacterError(400, 'Give a number of 1 or more.');
	return transaction(db, () => {
		const group = createGroup(db, user, entry.name);
		for (const w of who) setMember(db, user, group, w.characterId, w.count);
		return group;
	});
}

/** Player characters are the heroes, and the rest foes until the GM says otherwise in the fight. */
export function fightFrom(db: Db, user: SessionUser, id: string, who: Gathered[]): string {
	const entry = gathered(db, user, id, who);
	const pcs = new Set(peopleOf(db, id).flatMap((p) => (p.kind === 'pc' ? [p.id] : [])));
	return createFight(
		db,
		user,
		entry.name,
		who.map((w) => ({ ...w, side: pcs.has(w.characterId) ? 'heroes' : 'foes' }))
	);
}
