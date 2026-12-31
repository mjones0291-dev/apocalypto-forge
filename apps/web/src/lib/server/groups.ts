import { randomUUID } from 'node:crypto';
import type { CharacterDoc } from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import {
	CharacterError,
	createCharacter,
	getCharacter,
	gmOnly,
	setVisibility
} from './characters.ts';
import { transaction, type Db } from './db.ts';

/**
 * The GM's groups: the party, a faction, an encounter. One sheet may be in many groups. An NPC or
 * monster stands for `count` of its kind in each; a player character is always one.
 */
export interface Group {
	id: string;
	name: string;
	notes: string;
	members: { characterId: string; count: number }[];
}

const MAX_COUNT = 999;

function text(value: string, max: number): string {
	return value.trim().slice(0, max);
}

export function listGroups(db: Db, user: SessionUser): Group[] {
	gmOnly(user);
	const groups = db
		.prepare('SELECT id, name, notes FROM character_groups ORDER BY name COLLATE NOCASE')
		.all() as unknown as { id: string; name: string; notes: string }[];
	// A character taken off the roster is out of its groups until it is brought back.
	const members = db
		.prepare(
			`SELECT m.group_id, m.character_id, m.count FROM group_members m
			 JOIN characters c ON c.id = m.character_id
			 WHERE c.deleted_at IS NULL ORDER BY c.name COLLATE NOCASE`
		)
		.all() as unknown as { group_id: string; character_id: string; count: number }[];
	return groups.map((g) => ({
		...g,
		members: members
			.filter((m) => m.group_id === g.id)
			.map((m) => ({ characterId: m.character_id, count: m.count }))
	}));
}

export function getGroup(db: Db, user: SessionUser, id: string): Group {
	const group = listGroups(db, user).find((g) => g.id === id);
	if (!group) throw new CharacterError(404, 'No such group.');
	return group;
}

export function createGroup(db: Db, user: SessionUser, name: string): string {
	gmOnly(user);
	const clean = text(name, 120);
	if (!clean) throw new CharacterError(400, 'Give the group a name.');
	const id = randomUUID();
	db.prepare('INSERT INTO character_groups (id, name, created_at) VALUES (?, ?, ?)').run(
		id,
		clean,
		Date.now()
	);
	return id;
}

export function updateGroup(
	db: Db,
	user: SessionUser,
	id: string,
	change: { name: string; notes: string }
): void {
	getGroup(db, user, id);
	const name = text(change.name, 120);
	if (!name) throw new CharacterError(400, 'Give the group a name.');
	db.prepare('UPDATE character_groups SET name = ?, notes = ? WHERE id = ?').run(
		name,
		text(change.notes, 5000),
		id
	);
}

/** The group only: its members stay on the roster. */
export function deleteGroup(db: Db, user: SessionUser, id: string): void {
	getGroup(db, user, id);
	db.prepare('DELETE FROM character_groups WHERE id = ?').run(id);
}

/** Put a character in a group, or change how many of it there are; 0 takes it out. */
export function setMember(
	db: Db,
	user: SessionUser,
	groupId: string,
	characterId: string,
	count: number
): void {
	getGroup(db, user, groupId);
	if (!Number.isInteger(count) || count < 0 || count > MAX_COUNT)
		throw new CharacterError(400, `Give a number from 0 to ${MAX_COUNT}.`);
	if (count === 0) {
		db.prepare('DELETE FROM group_members WHERE group_id = ? AND character_id = ?').run(
			groupId,
			characterId
		);
		return;
	}
	const { doc } = getCharacter(db, user, characterId);
	if (doc.kind === 'pc' && count > 1)
		throw new CharacterError(400, `There is only one ${doc.name}.`);
	db.prepare(
		`INSERT INTO group_members (group_id, character_id, count) VALUES (?, ?, ?)
		 ON CONFLICT (group_id, character_id) DO UPDATE SET count = excluded.count`
	).run(groupId, characterId, count);
}

/**
 * Share every player character in a group with all the players, or stop sharing them. Its NPCs and
 * monsters are left as they are: the GM shows those one at a time.
 */
export function shareParty(db: Db, user: SessionUser, groupId: string, share: boolean): void {
	const { members } = getGroup(db, user, groupId);
	const to = share ? 'party' : 'owner';
	transaction(db, () => {
		for (const { characterId } of members)
			if (getCharacter(db, user, characterId).doc.kind === 'pc')
				setVisibility(db, user, characterId, to);
	});
}

/** Put a squad on the roster: a sheet for each kind of member, in a group with their numbers. */
export function createSquad(
	db: Db,
	user: SessionUser,
	name: string,
	members: { doc: CharacterDoc; count: number }[]
): string {
	gmOnly(user);
	const group = createGroup(db, user, name);
	for (const m of members) setMember(db, user, group, createCharacter(db, user, m.doc), m.count);
	return group;
}
