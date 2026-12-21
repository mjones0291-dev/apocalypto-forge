import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * SQLite through Node's built-in node:sqlite (no native build step, which matters on
 * Windows). Schema changes are append-only migrations, applied in order at startup.
 */
const migrations: string[] = [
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
	CREATE INDEX group_members_character ON group_members(character_id);`
];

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
			db.exec(migrations[i]!);
			db.exec(`PRAGMA user_version = ${i + 1}`);
			db.exec('COMMIT');
		} catch (err) {
			db.exec('ROLLBACK');
			throw err;
		}
	}
}

export const schemaVersion = migrations.length;
