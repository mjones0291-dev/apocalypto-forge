import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { LINKS, type EntryKind, type LinkKind } from '../world.ts';
import type { SessionUser } from './auth.ts';
import { CharacterError, gmOnly } from './characters.ts';
import { transaction, type Db } from './db.ts';
import { checkParent, findLink, Words, type Fact } from './world.ts';

/**
 * Places and organizations from a file the GM keeps outside the app. Each entry has a key there,
 * by which it is known again. What the file said when an entry was last taken in is kept with it,
 * so a newer file can be told from an entry the GM has worked on here since. Everything arrives
 * for the GM only; what is already shared stays as it is.
 */
const Key = z
	.string()
	.regex(/^[a-z0-9][a-z0-9-]{0,79}$/, 'A key is lower-case letters, digits and hyphens.');
const FileEntry = z.strictObject({
	key: Key,
	kind: Words.kind,
	type: Words.type.default(''),
	name: Words.name,
	parent: Key.optional(),
	description: Words.description.default(''),
	gmNotes: Words.gmNotes.default(''),
	facts: z
		.array(z.strictObject({ label: Words.label, value: Words.value }))
		.max(60)
		.default([]),
	links: z
		.array(
			z.strictObject({
				to: Key,
				kind: z.enum(Object.keys(LINKS) as [LinkKind, ...LinkKind[]]),
				note: z.string().trim().max(300).default('')
			})
		)
		.max(60)
		.default([])
});
type FileEntry = z.output<typeof FileEntry>;
const WorldFile = z.strictObject({
	format: z.literal('apocalypto-world'),
	version: z.literal(1),
	/** What the file was made from, for the GM to read. */
	source: z.string().max(300).default(''),
	entries: z.array(FileEntry).min(1).max(1000)
});
type WorldFile = z.output<typeof WorldFile>;

function readFile(json: string): WorldFile {
	let value: unknown;
	try {
		value = JSON.parse(json.replace(/^\uFEFF/, ''));
	} catch {
		throw new CharacterError(400, 'That is not a JSON file.');
	}
	const read = WorldFile.safeParse(value);
	if (!read.success) {
		const i = read.error.issues[0]!;
		throw new CharacterError(
			400,
			`The file could not be read at ${i.path.join('.')}: ${i.message}`
		);
	}
	const kinds = new Map<string, EntryKind>();
	for (const e of read.data.entries) {
		if (kinds.has(e.key)) throw new CharacterError(400, `The file has "${e.key}" twice.`);
		kinds.set(e.key, e.kind);
	}
	for (const e of read.data.entries) {
		if (e.parent && kinds.get(e.parent) !== e.kind)
			throw new CharacterError(
				400,
				`"${e.key}" lies in "${e.parent}", which is not a ${e.kind} in the file.`
			);
		for (const l of e.links)
			if (!kinds.has(l.to) || l.to === e.key)
				throw new CharacterError(400, `"${e.key}" has a link to "${l.to}", which does not work.`);
		if (new Set(e.links.map((l) => `${l.kind} ${l.to}`)).size < e.links.length)
			throw new CharacterError(400, `"${e.key}" has the same link twice.`);
		if (new Set(e.facts.map((f) => f.label)).size < e.facts.length)
			throw new CharacterError(400, `"${e.key}" has two figures of the same name.`);
	}
	return read.data;
}

/**
 * new: not here yet. same: nothing to do. changed: the file is newer, and nobody has touched the
 * entry here. edited: it was changed here, and taking the file's would lose that. removed: the GM
 * took it away.
 */
export type Standing = 'new' | 'same' | 'changed' | 'edited' | 'removed';
export interface PlanItem {
	key: string;
	name: string;
	kind: EntryKind;
	standing: Standing;
	/** Which parts the file would change. */
	parts: string[];
	/** Something here has the same name, but is not from the file. */
	namesake: boolean;
	/** Players see it, and would see its new words at once. */
	shared: boolean;
	/** Ticked to begin with: only what loses nothing of the GM's. */
	take: boolean;
}

interface Row {
	id: string;
	key: string | null;
	kind: EntryKind;
	type: string;
	name: string;
	description: string;
	gm_notes: string;
	facts: string;
	parent_id: string | null;
	parent_key: string | null;
	imported: string | null;
	shared: number;
	deleted_at: number | null;
}
const rows = (db: Db): Row[] =>
	db
		.prepare(
			`SELECT w.*, p.key AS parent_key FROM world_entries w
			 LEFT JOIN world_entries p ON p.id = w.parent_id`
		)
		.all() as unknown as Row[];

/** The words of an entry, laid out so that the file's and the app's can be compared. */
const PARTS = {
	kind: 'kind',
	type: 'type',
	name: 'name',
	parent: 'where it belongs',
	description: 'description',
	gmNotes: "GM's notes",
	facts: 'figures'
} as const;
type Content = Pick<FileEntry, 'kind' | 'type' | 'name' | 'description' | 'gmNotes' | 'facts'> & {
	parent: string | null;
};
const ofFile = (e: FileEntry): Content => ({
	kind: e.kind,
	type: e.type,
	name: e.name,
	parent: e.parent ?? null,
	description: e.description,
	gmNotes: e.gmNotes,
	facts: e.facts
});
const ofRow = (r: Row): Content => ({
	kind: r.kind,
	type: r.type,
	name: r.name,
	// One the GM made has no key; it is still not what the file says.
	parent: r.parent_id ? (r.parent_key ?? '') : null,
	description: r.description,
	gmNotes: r.gm_notes,
	facts: (JSON.parse(r.facts) as Fact[]).map(({ label, value }) => ({ label, value }))
});
const differing = (a: Content, b: Content) =>
	(Object.keys(PARTS) as (keyof typeof PARTS)[]).filter((k) => !isDeepStrictEqual(a[k], b[k]));

function planFor(file: WorldFile, all: Row[]): PlanItem[] {
	const byKey = new Map(all.flatMap((r) => (r.key ? [[r.key, r]] : [])));
	const byHand = new Set(
		all.flatMap((r) => (r.key || r.deleted_at !== null ? [] : [r.name.toLowerCase()]))
	);
	return file.entries.map((e) => {
		const row = byKey.get(e.key);
		const base = {
			key: e.key,
			name: e.name,
			kind: e.kind,
			namesake: false,
			shared: false,
			take: false
		};
		if (!row) {
			const namesake = byHand.has(e.name.toLowerCase());
			return { ...base, standing: 'new', parts: [], namesake, take: !namesake };
		}
		base.shared = row.shared === 1 && row.deleted_at === null;
		if (row.deleted_at !== null) return { ...base, standing: 'removed', parts: [] };
		const then = JSON.parse(row.imported!) as FileEntry;
		const parts: string[] = differing(ofFile(e), ofRow(row)).map((k) => PARTS[k]);
		if (!isDeepStrictEqual(e.links, then.links)) parts.push('links');
		if (!parts.length) return { ...base, standing: 'same', parts };
		const edited = differing(ofFile(then), ofRow(row)).length > 0;
		return { ...base, standing: edited ? 'edited' : 'changed', parts, take: !edited };
	});
}

export interface Plan {
	source: string;
	items: PlanItem[];
}
/** What taking in a file would do. Nothing is changed. */
export function planImport(db: Db, user: SessionUser, json: string): Plan {
	gmOnly(user);
	const file = readFile(json);
	return { source: file.source, items: planFor(file, rows(db)) };
}

/** Take in the entries named by `keys`, and nothing else. Returns how many. */
export function runImport(db: Db, user: SessionUser, json: string, keys: string[]): number {
	gmOnly(user);
	const file = readFile(json);
	const wanted = new Set(keys);
	const chosen = file.entries.filter((e) => wanted.has(e.key));
	if (!chosen.length) throw new CharacterError(400, 'Tick what to take in.');
	transaction(db, () => {
		const was = new Map(rows(db).flatMap((r) => (r.key ? [[r.key, r]] : [])));
		const ids = new Map([...was].map(([key, r]) => [key, r.id]));
		const now = Date.now();
		const add = db.prepare(
			'INSERT INTO world_entries (id, kind, name, key, updated_at) VALUES (?, ?, ?, ?, ?)'
		);
		// All of them first, so that parents and links can be to any of them.
		for (const e of chosen)
			if (!ids.has(e.key)) {
				const id = randomUUID();
				add.run(id, e.kind, e.name, e.key, now);
				ids.set(e.key, id);
			}
		const put = db.prepare(
			`UPDATE world_entries SET kind = ?, type = ?, parent_id = ?, name = ?, description = ?,
			 gm_notes = ?, facts = ?, imported = ?, revision = revision + 1, updated_at = ?,
			 shared = CASE WHEN deleted_at IS NULL THEN shared ELSE 0 END, deleted_at = NULL WHERE id = ?`
		);
		for (const e of chosen) {
			const row = was.get(e.key);
			const id = ids.get(e.key)!;
			if (row && row.kind !== e.kind)
				throw new CharacterError(400, `${row.name} is a ${row.kind} here, and not in the file.`);
			// A figure stays shared under its name; if two here share a name, only if both are.
			const here = row ? (JSON.parse(row.facts) as Fact[]) : [];
			const facts: Fact[] = e.facts.map((f) => {
				const like = here.filter((x) => x.label === f.label);
				return { ...f, shared: like.length > 0 && like.every((x) => x.shared) };
			});
			// Kept as far as it could be done: what waits for an entry not taken in shows as a change
			// the next time.
			const parent = e.parent && ids.has(e.parent) ? e.parent : undefined;
			const links = e.links.filter((l) => ids.has(l.to));
			const done: FileEntry = { ...e, links };
			if (!parent) delete done.parent;
			put.run(
				e.kind,
				e.type,
				parent ? ids.get(parent)! : null,
				e.name,
				e.description,
				e.gmNotes,
				JSON.stringify(facts),
				JSON.stringify(done),
				now,
				id
			);
			relink(
				db,
				id,
				ids,
				row?.imported ? (JSON.parse(row.imported) as FileEntry).links : [],
				links
			);
		}
		for (const e of chosen) {
			const at = db
				.prepare('SELECT parent_id FROM world_entries WHERE id = ?')
				.get(ids.get(e.key)!) as { parent_id: string | null };
			try {
				checkParent(db, ids.get(e.key)!, e.kind, at.parent_id ?? undefined);
			} catch (err) {
				if (err instanceof CharacterError)
					throw new CharacterError(
						400,
						`${e.name} cannot go where the file has it, because of what was moved here. Nothing was taken in.`
					);
				throw err;
			}
		}
	});
	return chosen.length;
}

/** Only what differs between the last file and this one, so a link the GM took off stays off. */
function relink(
	db: Db,
	id: string,
	ids: Map<string, string>,
	before: FileEntry['links'],
	after: FileEntry['links']
): void {
	const same = (a: FileEntry['links'][number], b: FileEntry['links'][number]) =>
		a.to === b.to && a.kind === b.kind;
	for (const l of before) {
		if (after.some((x) => same(x, l)) || !ids.has(l.to)) continue;
		const at = findLink(db, id, ids.get(l.to)!, l.kind);
		if (at)
			db.prepare('DELETE FROM entry_links WHERE from_id = ? AND to_id = ? AND kind = ?').run(
				...at,
				l.kind
			);
	}
	for (const l of after) {
		const then = before.find((x) => same(x, l));
		if (then && then.note === l.note) continue;
		const at = findLink(db, id, ids.get(l.to)!, l.kind);
		if (at)
			db.prepare(
				'UPDATE entry_links SET note = ? WHERE from_id = ? AND to_id = ? AND kind = ?'
			).run(l.note, ...at, l.kind);
		else if (!then)
			db.prepare('INSERT INTO entry_links (from_id, to_id, kind, note) VALUES (?, ?, ?, ?)').run(
				id,
				ids.get(l.to)!,
				l.kind,
				l.note
			);
	}
}
