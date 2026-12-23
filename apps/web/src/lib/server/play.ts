import {
	changeState,
	evaluate,
	fighter,
	fitState,
	freshState,
	gearAsIs,
	playProfile,
	PlayState,
	StatePatch,
	type CharacterDoc,
	type Fighter,
	type PlayProfile
} from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import {
	canEdit,
	CharacterError,
	getCharacter,
	isGm,
	listCharacters,
	type Character
} from './characters.ts';
import type { Db } from './db.ts';
import { rules } from './ruleset.ts';

/**
 * What play has done to each character: Wounds, Bennies, rounds, Wear. It is kept beside the
 * sheet, so it never makes a new version. An unhurt character has no row, and so follows its
 * sheet when that changes.
 */
export const profileOf = (doc: CharacterDoc): PlayProfile =>
	playProfile(doc, evaluate(doc, rules), rules);

/** What a sheet brings to a fight: how it stands, and what it attacks and rolls with. */
export function broughtBy(doc: CharacterDoc): { profile: PlayProfile; fighter: Fighter } {
	const ev = evaluate(doc, rules);
	return { profile: playProfile(doc, ev, rules), fighter: fighter(doc, ev, rules) };
}

/** A state as it is saved; nothing at all when it is as good as new. */
export function toSaved(state: PlayState, profile: PlayProfile): string | null {
	const text = JSON.stringify(PlayState.parse(state));
	return text === JSON.stringify(freshState(profile)) ? null : text;
}

export function savedState(db: Db, characterId: string): string | null {
	const row = db
		.prepare('SELECT state FROM character_state WHERE character_id = ?')
		.get(characterId) as { state: string } | undefined;
	return row ? JSON.stringify(PlayState.parse(JSON.parse(row.state))) : null;
}

export function stateOf(db: Db, characterId: string, profile: PlayProfile): PlayState {
	const saved = savedState(db, characterId);
	return saved ? fitState(PlayState.parse(JSON.parse(saved)), profile) : freshState(profile);
}

export function writeState(db: Db, user: SessionUser, characterId: string, saved: string | null) {
	if (saved === null)
		db.prepare('DELETE FROM character_state WHERE character_id = ?').run(characterId);
	else
		db.prepare(
			`INSERT INTO character_state (character_id, state, updated_at, updated_by) VALUES (?, ?, ?, ?)
			 ON CONFLICT (character_id) DO UPDATE SET state = excluded.state,
				updated_at = excluded.updated_at, updated_by = excluded.updated_by`
		).run(characterId, saved, Date.now(), user.id);
}

/** The open fight that keeps this character's state, if there is one. */
export function openFightOf(db: Db, characterId: string): { id: string; name: string } | undefined {
	return db
		.prepare(
			`SELECT f.id, f.name FROM fight_characters k JOIN fights f ON f.id = k.fight_id
			 WHERE k.character_id = ?`
		)
		.get(characterId) as { id: string; name: string } | undefined;
}

export interface Condition {
	profile: PlayProfile;
	state: PlayState;
	/** The user may change it here: not while a fight keeps it. */
	canChange: boolean;
	inFight: boolean;
	/** The fight itself, for the GM. */
	fight?: { id: string; name: string };
}

/** How a character stands, for its player and the GM; nobody else is told. */
export function conditionOf(db: Db, user: SessionUser, characterId: string): Condition | undefined {
	const c = getCharacter(db, user, characterId);
	if (!canEdit(user, c)) return undefined;
	const profile = profileOf(c.doc);
	const fight = openFightOf(db, c.id);
	return {
		profile,
		state: stateOf(db, c.id, profile),
		canChange: !fight,
		inFight: Boolean(fight),
		...(fight && isGm(user) ? { fight: { ...fight } } : {})
	};
}

/**
 * The sheet to show, its gear list counting the rounds there are now. Only for showing: weapons
 * are found by their entries as written. Whoever may not see how the character stands sees it as
 * it was written.
 */
export function docAsIs(db: Db, user: SessionUser, c: Character): CharacterDoc {
	const now = conditionOf(db, user, c.id);
	return now ? { ...c.doc, gear: gearAsIs(c.doc, now.state, now.profile, rules) } : c.doc;
}

/** Read changes sent by a browser. */
export function readPatch(value: unknown): StatePatch {
	const read = StatePatch.safeParse(value);
	if (!read.success) throw new CharacterError(400, 'That is not a change that can be made.');
	return read.data as StatePatch;
}

/** Change how a character stands, outside a fight. */
export function changeCondition(
	db: Db,
	user: SessionUser,
	characterId: string,
	value: unknown
): PlayState {
	const now = conditionOf(db, user, characterId);
	if (!now) throw new CharacterError(403, 'Only the owner and the GM can change this character.');
	if (!now.canChange)
		throw new CharacterError(409, 'This character is in a fight, which keeps track of this.');
	const next = changeState(now.state, readPatch(value), now.profile);
	writeState(db, user, characterId, toSaved(next, now.profile));
	return next;
}

/** Everyone outside a fight starts the session with their Bennies again (SWADE p. 89). */
export function resetBennies(db: Db, user: SessionUser): void {
	for (const c of listCharacters(db, user)) {
		if (savedState(db, c.id) === null || openFightOf(db, c.id)) continue;
		const profile = profileOf(c.doc);
		const state = { ...stateOf(db, c.id, profile), bennies: profile.bennies };
		writeState(db, user, c.id, toSaved(state, profile));
	}
}
