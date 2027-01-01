import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { REBUILT_HEALER } from './rebuilt-veterans.data.ts';
import { rebuildVeteran } from './rebuilt-veterans.ts';
import { correctSpecializations } from './specializations.ts';

/**
 * SQLite through Node's built-in node:sqlite (no native build step, which matters on
 * Windows). Schema changes are append-only migrations, applied in order at startup.
 */
const migrations: (string | ((db: DatabaseSync) => void))[] = [
	// 1: users, sessions, invites
	`CREATE TABLE users (
		id TEXT PRIMARY KEY,
		username TEXT NOT NULL UNIQUE COLLATE NOCASE,
		display_name TEXT NOT NULL,
		password_hash TEXT NOT NULL,
		role TEXT NOT NULL CHECK (role IN ('gm', 'player')),
		created_at INTEGER NOT NULL
	);
	CREATE TABLE sessions (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		expires_at INTEGER NOT NULL
	);
	CREATE INDEX sessions_user ON sessions(user_id);
	CREATE TABLE invites (
		id TEXT PRIMARY KEY,
		role TEXT NOT NULL CHECK (role IN ('gm', 'player')),
		note TEXT NOT NULL DEFAULT '',
		created_by TEXT NOT NULL REFERENCES users(id),
		created_at INTEGER NOT NULL,
		expires_at INTEGER NOT NULL,
		used_by TEXT REFERENCES users(id),
		used_at INTEGER
	);`,
	// 2: characters, stored as versioned JSON documents
	`CREATE TABLE characters (
		id TEXT PRIMARY KEY,
		owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		kind TEXT NOT NULL CHECK (kind IN ('pc', 'npc', 'monster')),
		name TEXT NOT NULL,
		ruleset_id TEXT NOT NULL,
		visibility TEXT NOT NULL DEFAULT 'owner' CHECK (visibility IN ('owner', 'party', 'gm')),
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL
	);
	CREATE INDEX characters_owner ON characters(owner_id);
	CREATE TABLE character_versions (
		character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
		version INTEGER NOT NULL,
		document TEXT NOT NULL,
		created_by TEXT NOT NULL REFERENCES users(id),
		created_at INTEGER NOT NULL,
		PRIMARY KEY (character_id, version)
	);`,
	// 3: where a character stands with the GM, the veteran it began as, the version whose settled
	// part a player may not change, and soft deletion
	`ALTER TABLE characters ADD COLUMN status TEXT NOT NULL DEFAULT 'draft'
		CHECK (status IN ('draft', 'submitted', 'approved'));
	ALTER TABLE characters ADD COLUMN veteran TEXT;
	ALTER TABLE characters ADD COLUMN settled_version INTEGER NOT NULL DEFAULT 1;
	ALTER TABLE characters ADD COLUMN deleted_at INTEGER;`,
	// 4: the GM's groups of NPCs and monsters
	`CREATE TABLE character_groups (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		notes TEXT NOT NULL DEFAULT '',
		created_at INTEGER NOT NULL
	);
	CREATE TABLE group_members (
		group_id TEXT NOT NULL REFERENCES character_groups(id) ON DELETE CASCADE,
		character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
		count INTEGER NOT NULL DEFAULT 1 CHECK (count > 0),
		PRIMARY KEY (group_id, character_id)
	);
	CREATE INDEX group_members_character ON group_members(character_id);`,
	// 5: saved veterans without the free specializations, each as a new version
	correctVeterans,
	// 6: the GM's settings and setting notes for AI writing, and what each request cost
	`CREATE TABLE settings (
		key TEXT PRIMARY KEY,
		value TEXT NOT NULL
	);
	CREATE TABLE ai_calls (
		id INTEGER PRIMARY KEY,
		user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
		purpose TEXT NOT NULL,
		at INTEGER NOT NULL,
		outcome TEXT NOT NULL,
		input_tokens INTEGER NOT NULL DEFAULT 0,
		output_tokens INTEGER NOT NULL DEFAULT 0,
		cost INTEGER NOT NULL
	);
	CREATE INDEX ai_calls_at ON ai_calls(at);`,
	// 7: links for choosing a new password, at most one for each account
	`CREATE TABLE password_resets (
		user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
		id TEXT NOT NULL UNIQUE,
		expires_at INTEGER NOT NULL
	);`,
	// 8: invitations for a whole group, open until the GM closes them; and removed accounts, which
	// keep their row because the history of characters names them
	`ALTER TABLE invites ADD COLUMN many INTEGER NOT NULL DEFAULT 0;
	ALTER TABLE invites ADD COLUMN closed_at INTEGER;
	ALTER TABLE users ADD COLUMN invite_id TEXT REFERENCES invites(id);
	ALTER TABLE users ADD COLUMN removed_at INTEGER;
	UPDATE users SET invite_id = (SELECT i.id FROM invites i WHERE i.used_by = users.id);`,
	// 9: saved veterans are their players' to change, as new ones now are
	openVeterans,
	// 10: untouched veterans as rebuilt from their players' own sheets, each as a new version
	rebuildVeterans,
	// 11: untouched copies of the blessed healer, with the Advances the player's Hero Lab file records
	rebuildHealers,
	// 12: what play does to a character, apart from its sheet, with no row while it is unhurt; and
	// fights, each a list of steps that is replayed to see how it stands
	`CREATE TABLE character_state (
		character_id TEXT PRIMARY KEY REFERENCES characters(id),
		state TEXT NOT NULL,
		updated_at INTEGER NOT NULL,
		updated_by TEXT NOT NULL REFERENCES users(id)
	);
	CREATE TABLE fights (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		ended_at INTEGER,
		revision INTEGER NOT NULL DEFAULT 0
	);
	CREATE TABLE fight_steps (
		fight_id TEXT NOT NULL REFERENCES fights(id) ON DELETE CASCADE,
		seq INTEGER NOT NULL,
		at INTEGER NOT NULL,
		by TEXT NOT NULL REFERENCES users(id),
		step TEXT NOT NULL,
		undone_at INTEGER,
		PRIMARY KEY (fight_id, seq)
	);
	-- Whose state goes back to them is in one open fight at most.
	CREATE TABLE fight_characters (
		character_id TEXT PRIMARY KEY REFERENCES characters(id),
		fight_id TEXT NOT NULL REFERENCES fights(id) ON DELETE CASCADE
	);`,
	// 13: the GM's maps; a fight has its own copy of one, in its steps
	`CREATE TABLE maps (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		map TEXT NOT NULL,
		revision INTEGER NOT NULL DEFAULT 1,
		updated_at INTEGER NOT NULL
	);`,
	// 14: places and organizations, how they stand to each other, and who belongs to them. All of it
	// is the GM's until shared, piece by piece. `key` and `imported` are for what came from a file:
	// its name there, and what the file said when it was last taken in
	`CREATE TABLE world_entries (
		id TEXT PRIMARY KEY,
		kind TEXT NOT NULL CHECK (kind IN ('place', 'organization')),
		type TEXT NOT NULL DEFAULT '',
		parent_id TEXT REFERENCES world_entries(id) ON DELETE SET NULL,
		name TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		gm_notes TEXT NOT NULL DEFAULT '',
		facts TEXT NOT NULL DEFAULT '[]',
		shared INTEGER NOT NULL DEFAULT 0,
		revision INTEGER NOT NULL DEFAULT 1,
		key TEXT UNIQUE,
		imported TEXT,
		updated_at INTEGER NOT NULL,
		deleted_at INTEGER
	);
	CREATE INDEX world_entries_parent ON world_entries(parent_id);
	CREATE TABLE entry_links (
		from_id TEXT NOT NULL REFERENCES world_entries(id) ON DELETE CASCADE,
		to_id TEXT NOT NULL REFERENCES world_entries(id) ON DELETE CASCADE,
		kind TEXT NOT NULL,
		note TEXT NOT NULL DEFAULT '',
		shared INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (from_id, to_id, kind),
		CHECK (from_id <> to_id)
	);
	CREATE INDEX entry_links_to ON entry_links(to_id);
	CREATE TABLE entry_characters (
		entry_id TEXT NOT NULL REFERENCES world_entries(id) ON DELETE CASCADE,
		character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
		role TEXT NOT NULL DEFAULT '',
		count INTEGER NOT NULL DEFAULT 1 CHECK (count > 0),
		shared INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (entry_id, character_id)
	);
	CREATE INDEX entry_characters_character ON entry_characters(character_id);`,
	// 15: vehicle designs, stored as characters are. The GM's notes have a column of their own, so
	// that they are in no document, version or copy that a player is sent.
	`CREATE TABLE vehicles (
		id TEXT PRIMARY KEY,
		owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		name TEXT NOT NULL,
		ruleset_id TEXT NOT NULL,
		visibility TEXT NOT NULL DEFAULT 'owner' CHECK (visibility IN ('owner', 'party')),
		status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved')),
		gm_notes TEXT NOT NULL DEFAULT '',
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		deleted_at INTEGER
	);
	CREATE INDEX vehicles_owner ON vehicles(owner_id);
	CREATE TABLE vehicle_versions (
		vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
		version INTEGER NOT NULL,
		document TEXT NOT NULL,
		created_by TEXT NOT NULL REFERENCES users(id),
		created_at INTEGER NOT NULL,
		PRIMARY KEY (vehicle_id, version)
	);`,
	// 16: community sheets, one to a place, as the list of what has happened to each. `draft` is
	// a roll the GM has not accepted yet, and like the notes it is never for players.
	`CREATE TABLE communities (
		entry_id TEXT PRIMARY KEY REFERENCES world_entries(id) ON DELETE CASCADE,
		start TEXT NOT NULL,
		draft TEXT,
		gm_notes TEXT NOT NULL DEFAULT '',
		shared INTEGER NOT NULL DEFAULT 0,
		revision INTEGER NOT NULL DEFAULT 1,
		created_at INTEGER NOT NULL
	);
	CREATE TABLE community_steps (
		entry_id TEXT NOT NULL REFERENCES communities(entry_id) ON DELETE CASCADE,
		seq INTEGER NOT NULL,
		at INTEGER NOT NULL,
		by TEXT REFERENCES users(id) ON DELETE SET NULL,
		step TEXT NOT NULL,
		undone_at INTEGER,
		PRIMARY KEY (entry_id, seq)
	);`,
	// 17: the campaign's log, by the dates of the game. What an entry is about goes in `log_links`,
	// one thing to a row. The calendar itself is one of the settings.
	`CREATE TABLE log_entries (
		id TEXT PRIMARY KEY,
		date TEXT NOT NULL,
		time TEXT,
		title TEXT NOT NULL,
		text TEXT NOT NULL DEFAULT '',
		gm_notes TEXT NOT NULL DEFAULT '',
		shared INTEGER NOT NULL DEFAULT 0,
		revision INTEGER NOT NULL DEFAULT 1,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		deleted_at INTEGER
	);
	CREATE INDEX log_entries_date ON log_entries(date);
	CREATE TABLE log_links (
		log_id TEXT NOT NULL REFERENCES log_entries(id) ON DELETE CASCADE,
		character_id TEXT REFERENCES characters(id) ON DELETE CASCADE,
		entry_id TEXT REFERENCES world_entries(id) ON DELETE CASCADE,
		fight_id TEXT REFERENCES fights(id) ON DELETE CASCADE,
		CHECK ((character_id IS NOT NULL) + (entry_id IS NOT NULL) + (fight_id IS NOT NULL) = 1),
		UNIQUE (log_id, character_id),
		UNIQUE (log_id, entry_id),
		UNIQUE (log_id, fight_id)
	);
	CREATE INDEX log_links_character ON log_links(character_id);
	CREATE INDEX log_links_entry ON log_links(entry_id);
	CREATE INDEX log_links_fight ON log_links(fight_id);`,
	// 18: the weather and the day's Vigor roll, each day a row, and the steps that made the calendar
	// as it is. A step keeps what it changed from and to, so that it can be undone and done again.
	// `turn` is the order they were last done in. `calendar_fatigue` is every change to a character's
	// Fatigue that came of it, which outlives the steps, since a roll can be deleted without them. Log entries keep what they said before.
	`CREATE TABLE calendar_days (
		date TEXT PRIMARY KEY,
		weather TEXT,
		roll TEXT
	);
	CREATE TABLE calendar_steps (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		turn INTEGER NOT NULL,
		at INTEGER NOT NULL,
		by TEXT REFERENCES users(id) ON DELETE SET NULL,
		what TEXT NOT NULL,
		changes TEXT NOT NULL,
		note TEXT,
		undone_at INTEGER
	);
	CREATE TABLE calendar_fatigue (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		step_id INTEGER NOT NULL,
		date TEXT NOT NULL,
		character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
		was INTEGER NOT NULL,
		now INTEGER NOT NULL,
		was_out INTEGER NOT NULL,
		now_out INTEGER NOT NULL
	);
	CREATE INDEX calendar_fatigue_character ON calendar_fatigue(character_id);
	CREATE TABLE log_versions (
		log_id TEXT NOT NULL REFERENCES log_entries(id) ON DELETE CASCADE,
		revision INTEGER NOT NULL,
		saved TEXT NOT NULL,
		at INTEGER NOT NULL,
		PRIMARY KEY (log_id, revision)
	);`,
	// 19: how far the passing of time has been counted, and the party's stores. Counting begins at
	// the date the calendar has now.
	`CREATE TABLE calendar_marks (
		key TEXT PRIMARY KEY,
		value TEXT NOT NULL
	);
	INSERT INTO calendar_marks (key, value)
		SELECT 'settled', json_quote(json_extract(value, '$.date')) FROM settings WHERE key = 'calendar';`
];

/** How many Advances each veteran was issued with as settled, and the level they were built to. */
const ISSUED_SET: Record<string, number> = {
	'anathema-vice': 16,
	'blessed-healer': 4,
	'don-wulf': 16,
	'lars-jorgenson': 0,
	'sven-gheit-martel': 16,
	'waylon-hamrick': 16
};
const ISSUED_LEVEL = 18;

/**
 * Take off the lock a veteran was issued with, in every version so that bringing back an old one
 * does not bring back the lock. One the GM has settled since, by setting another number or by
 * granting an approved character an Advance, stays as the GM has it.
 */
function openVeterans(db: DatabaseSync): void {
	const open = db.prepare(
		`UPDATE character_versions SET document = json_remove(document, '$.setAdvances')
		 WHERE json_extract(document, '$.setAdvances') = :n AND character_id IN (
			SELECT c.id FROM characters c
			JOIN character_versions s ON s.character_id = c.id AND s.version = c.settled_version
			WHERE c.veteran = :veteran
				AND json_extract(s.document, '$.setAdvances') = :n
				AND json_extract(s.document, '$.targetAdvances') = :level)`
	);
	for (const [veteran, n] of Object.entries(ISSUED_SET))
		open.run({ veteran, n, level: ISSUED_LEVEL });
}

function correctVeterans(db: DatabaseSync): void {
	replaceVeterans(db, 'Specializations', (r) => correctSpecializations(r.veteran, r.doc));
}

/** Drafts on the roster only: one submitted or approved is as its player or the GM settled it. */
function rebuildVeterans(db: DatabaseSync): void {
	replaceVeterans(db, 'Rebuild', (r) =>
		r.status === 'draft' && r.deleted_at === null ? rebuildVeteran(r.veteran, r.doc) : undefined
	);
}

function rebuildHealers(db: DatabaseSync): void {
	replaceVeterans(
		db,
		'Healer',
		(r) =>
			r.status === 'draft' && r.deleted_at === null
				? rebuildVeteran(r.veteran, r.doc, REBUILT_HEALER)
				: undefined,
		'blessed-healer'
	);
}

interface SavedVeteran {
	id: string;
	name: string;
	veteran: string;
	status: string;
	deleted_at: number | null;
	version: number;
	document: string;
	created_by: string;
}

/**
 * Save what `change` makes of each veteran's newest version as a new one, if it makes anything.
 * `only` names the one veteran looked at.
 */
function replaceVeterans(
	db: DatabaseSync,
	label: string,
	change: (r: SavedVeteran & { doc: unknown }) => unknown,
	only?: string
): void {
	const rows = db
		.prepare(
			`SELECT c.id, c.name, c.veteran, c.status, c.deleted_at, v.version, v.document, v.created_by
			 FROM characters c
			 JOIN character_versions v ON v.character_id = c.id
				AND v.version = (SELECT MAX(version) FROM character_versions WHERE character_id = c.id)
			 WHERE c.veteran IS NOT NULL AND (:only IS NULL OR c.veteran = :only)`
		)
		.all({ only: only ?? null }) as unknown as SavedVeteran[];
	for (const r of rows) {
		const doc = change({ ...r, doc: JSON.parse(r.document) });
		console.log(
			`${label}: ${r.name} ${doc ? 'corrected' : `left as saved, ${r.status}`} (${r.id})`
		);
		if (!doc) continue;
		const now = Date.now();
		db.prepare(
			'INSERT INTO character_versions (character_id, version, document, created_by, created_at) VALUES (?, ?, ?, ?, ?)'
		).run(r.id, r.version + 1, JSON.stringify(doc), r.created_by, now);
		// What was settled is settled as corrected, or its player could save nothing more.
		db.prepare('UPDATE characters SET settled_version = ?, updated_at = ? WHERE id = ?').run(
			r.version + 1,
			now,
			r.id
		);
	}
}

export type Db = DatabaseSync;

export function openDb(file: string, upTo?: number): Db {
	if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
	const db = new DatabaseSync(file);
	db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
	migrate(db, upTo);
	return db;
}

/** Apply the migrations the database lacks. `upTo` stops early, for tests of an older one. */
export function migrate(db: Db, upTo = migrations.length): void {
	const current = Number(
		(db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
	);
	for (let i = current; i < upTo; i++) {
		db.exec('BEGIN');
		try {
			const step = migrations[i]!;
			if (typeof step === 'string') db.exec(step);
			else step(db);
			db.exec(`PRAGMA user_version = ${i + 1}`);
			db.exec('COMMIT');
		} catch (err) {
			db.exec('ROLLBACK');
			throw err;
		}
	}
}

export const schemaVersion = migrations.length;

/** All of it or none of it. */
export function transaction<T>(db: Db, work: () => T): T {
	db.exec('BEGIN IMMEDIATE');
	try {
		const out = work();
		db.exec('COMMIT');
		return out;
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
}
