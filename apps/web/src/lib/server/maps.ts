import { randomUUID } from 'node:crypto';
import { blankMap, FightError, FightMap, YARDS } from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { CharacterError, gmOnly } from './characters.ts';
import type { Db } from './db.ts';
import { isWhole, letGo, sweep } from './pictures.ts';

/**
 * The GM's maps, to be fought on as often as they like: a fight takes a copy, so what is blown up
 * in one is whole again in the next.
 */
export interface MapInfo {
	id: string;
	name: string;
	w: number;
	h: number;
	updatedAt: number;
}
export interface SavedMap {
	id: string;
	/** Goes up with each save, so that two windows do not undo each other's work. */
	revision: number;
	map: FightMap;
}

const nameFor = (name: string): string => {
	const clean = name.trim().slice(0, 120);
	if (!clean) throw new CharacterError(400, 'Give the map a name.');
	return clean;
};
function read(value: unknown): FightMap {
	const map = FightMap.safeParse(value);
	if (!map.success) throw new CharacterError(400, 'That is not a map.');
	if (map.data.picture && !isWhole(map.data.picture))
		throw new CharacterError(400, 'The picture of this map is not all there. Choose it again.');
	return { ...map.data, name: nameFor(map.data.name) };
}

export function listMaps(db: Db, user: SessionUser): MapInfo[] {
	gmOnly(user);
	return (
		db
			.prepare(
				`SELECT id, name, json_extract(map, '$.w') AS w, json_extract(map, '$.h') AS h,
					updated_at AS updatedAt FROM maps ORDER BY name COLLATE NOCASE, id`
			)
			.all() as unknown as MapInfo[]
	).map((m) => ({ ...m }));
}

export function getMap(db: Db, user: SessionUser, id: string): SavedMap {
	gmOnly(user);
	const row = db.prepare('SELECT revision, map FROM maps WHERE id = ?').get(id) as
		{ revision: number; map: string } | undefined;
	if (!row) throw new CharacterError(404, 'No such map.');
	return { id, revision: row.revision, map: JSON.parse(row.map) as FightMap };
}

/** Save a map as a new one. */
export function addMap(db: Db, user: SessionUser, value: unknown): string {
	gmOnly(user);
	const map = read(value);
	const id = randomUUID();
	db.prepare('INSERT INTO maps (id, name, map, updated_at) VALUES (?, ?, ?, ?)').run(
		id,
		map.name,
		JSON.stringify(map),
		Date.now()
	);
	return id;
}

/** A blank map, its size given in squares or in yards. */
export function blankFrom(name: string, w: number, h: number, unit: string): FightMap {
	const squares = (n: number) => (unit === 'yards' ? Math.ceil(n / YARDS) : n);
	try {
		return blankMap(squares(w), squares(h), nameFor(name));
	} catch (err) {
		if (err instanceof FightError) throw new CharacterError(400, err.message);
		throw err;
	}
}

/** Save a map over the one it was. `base` is the revision it was made from. */
export function saveMap(
	db: Db,
	user: SessionUser,
	id: string,
	base: unknown,
	value: unknown
): number {
	const { revision, map: was } = getMap(db, user, id);
	if (revision !== base)
		throw new CharacterError(409, 'This map was changed in another window. Load the page again.');
	const map = read(value);
	db.prepare(
		'UPDATE maps SET name = ?, map = ?, revision = revision + 1, updated_at = ? WHERE id = ?'
	).run(map.name, JSON.stringify(map), Date.now(), id);
	if (was.picture && was.picture.id !== map.picture?.id) letGo(was.picture.id);
	return revision + 1;
}

/** Fights on it have their own copy, and keep it. */
export function deleteMap(db: Db, user: SessionUser, id: string): void {
	getMap(db, user, id);
	db.prepare('DELETE FROM maps WHERE id = ?').run(id);
	sweep(db);
}
