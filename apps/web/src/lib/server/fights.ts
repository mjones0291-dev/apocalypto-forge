import { randomInt, randomUUID } from 'node:crypto';
import {
	applyStep,
	calmState,
	DECK,
	emptyFight,
	FightError,
	Paint,
	planStep,
	replayFight,
	REVEALS,
	RollAsks,
	Runs,
	Spot,
	type Ask,
	type Card,
	type Fight,
	type Joiner,
	type PlayState,
	type Step
} from '@sw-char/engine';
import { z } from 'zod';
import type { SessionUser } from './auth.ts';
import { CharacterError, getCharacter, gmOnly, listCharacters } from './characters.ts';
import { transaction, type Db } from './db.ts';
import { getGroup } from './groups.ts';
import { blankFrom, getMap } from './maps.ts';
import { sweep } from './pictures.ts';
import {
	broughtBy,
	openFightOf,
	readPatch,
	resetBennies,
	savedState,
	stateOf,
	toSaved,
	writeState
} from './play.ts';

/**
 * Fights, run by the GM. A fight is the list of its steps: each request replays them, so nothing
 * is lost when the server stops, and undoing takes the last one off. What a step does to a
 * character whose state is kept is written to that character in the same transaction.
 */
export interface FightInfo {
	id: string;
	name: string;
	createdAt: number;
	endedAt: number | null;
	revision: number;
}

export interface FightView extends FightInfo {
	fight: Fight;
	/** `by` is the player who did it; nobody when it was the GM. */
	log: { seq: number; at: number; type: Step['type']; text: string; by?: string }[];
	/** The sheet version of each character in it now, to offer the newer one. */
	versions: Record<string, number>;
}

const MAX_COUNT = 60;
const MAX_COMBATANTS = 150;
const POOL = 'gm_bennies';

// ---- what a browser may ask for -----------------------------------------------

const Id = z.string().min(1).max(64);
const Side = z.enum(['heroes', 'foes', 'others']);
const CardId = z.string().refine((c) => DECK.includes(c), 'That is not a card.');
const Who = z.strictObject({
	characterId: Id,
	count: z.number().int().min(1).max(MAX_COUNT),
	side: Side,
	/** An NPC's state goes back to its sheet; a player character's always does. */
	keep: z.boolean().default(false)
});
export type Who = z.input<typeof Who>;

const FightRequest = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('join'), who: z.array(Who).min(1).max(60) }),
	z.strictObject({ type: z.literal('leave'), ids: z.array(Id).min(1) }),
	z.strictObject({ type: z.literal('side'), id: Id, side: Side }),
	z.strictObject({ type: z.literal('rename'), id: Id, name: z.string() }),
	z.strictObject({ type: z.literal('sheet'), characterId: Id }),
	z.strictObject({ type: z.literal('unit'), ids: z.array(Id).min(1), with: Id.optional() }),
	z.strictObject({ type: z.literal('deal'), typed: z.record(Id, CardId).optional() }),
	z.strictObject({
		type: z.literal('card'),
		unit: Id,
		typed: CardId.optional(),
		paidBy: Id.optional()
	}),
	z.strictObject({
		type: z.literal('forewarn'),
		by: Id,
		unit: Id,
		typed: CardId.optional()
	}),
	z.strictObject({ type: z.literal('give'), from: Id, card: CardId, unit: Id.optional() }),
	z.strictObject({ type: z.literal('next'), unit: Id.optional() }),
	z.strictObject({ type: z.literal('hold'), unit: Id }),
	z.strictObject({ type: z.literal('go'), unit: Id }),
	z.strictObject({
		type: z.literal('change'),
		id: Id,
		patch: z.unknown(),
		cost: z.number().int().min(0).max(9999).optional()
	}),
	/** Actions meant this turn, and one used or handed back. */
	z.strictObject({
		type: z.literal('actions'),
		id: Id,
		of: z.number().int().min(1).max(4).optional(),
		used: z.union([z.literal(1), z.literal(-1)]).optional()
	}),
	z.strictObject({ type: z.literal('pool'), n: z.number().int().min(0).max(99) }),
	z.strictObject({ type: z.literal('share'), on: z.boolean() }),
	z.strictObject({ type: z.literal('light'), light: z.number().int() }),
	z.strictObject({ type: z.literal('cold'), ids: z.array(Id).min(1), cold: z.boolean() }),
	z.strictObject({
		type: z.literal('show'),
		who: z
			.array(z.strictObject({ ids: z.array(Id).min(1), name: z.string().optional() }))
			.min(1)
			.max(MAX_COMBATANTS)
	}),
	z.strictObject({ type: z.literal('hide'), ids: z.array(Id).min(1) }),
	z.strictObject({ type: z.literal('known'), id: Id, name: z.string() }),
	z.strictObject({
		type: z.literal('reveal'),
		ids: z.array(Id).min(1),
		what: z.array(z.enum(REVEALS))
	}),
	/** A saved map, by its id; or a blank one made on the spot. */
	z.strictObject({
		type: z.literal('map'),
		id: Id.optional(),
		blank: z
			.strictObject({
				name: z.string().max(120),
				w: z.number(),
				h: z.number(),
				unit: z.enum(['squares', 'yards'])
			})
			.optional()
	}),
	z.strictObject({ type: z.literal('mapseen'), on: z.boolean() }),
	z.strictObject({ type: z.literal('paint'), runs: Runs, paint: Paint }),
	z.strictObject({
		type: z.literal('place'),
		ids: z.array(Id).min(1).max(MAX_COMBATANTS),
		at: Spot
	}),
	z.strictObject({ type: z.literal('unplace'), ids: z.array(Id).min(1) }),
	z.strictObject({ type: z.literal('note'), text: z.string() }),
	z.strictObject({ type: z.literal('end') }),
	/** The last step, or an earlier one of a player's. */
	z.strictObject({ type: z.literal('undo'), seq: z.number().int().optional() }),
	...RollAsks
]);
export type FightRequest = z.input<typeof FightRequest>;

// ---- reading --------------------------------------------------------------------

const INFO = `SELECT id, name, created_at AS createdAt, ended_at AS endedAt, revision FROM fights`;

export function listFights(db: Db, user: SessionUser): FightInfo[] {
	gmOnly(user);
	return (
		db.prepare(`${INFO} ORDER BY ended_at IS NOT NULL, created_at DESC`).all() as unknown[]
	).map((r) => ({ ...(r as FightInfo) }));
}

function info(db: Db, user: SessionUser, id: string): FightInfo {
	gmOnly(user);
	const row = db.prepare(`${INFO} WHERE id = ?`).get(id) as unknown as FightInfo | undefined;
	if (!row) throw new CharacterError(404, 'No such fight.');
	return { ...row };
}

interface SavedStep {
	seq: number;
	at: number;
	step: Step;
	/** The player who took it. */
	by?: string;
}
export const stepsOf = (db: Db, id: string): SavedStep[] =>
	(
		db
			.prepare(
				`SELECT s.seq, s.at, s.step, CASE u.role WHEN 'player' THEN u.display_name END AS player
				 FROM fight_steps s LEFT JOIN users u ON u.id = s.by
				 WHERE s.fight_id = ? AND s.undone_at IS NULL ORDER BY s.seq`
			)
			.all(id) as unknown as { seq: number; at: number; step: string; player: string | null }[]
	).map((r) => ({
		seq: r.seq,
		at: r.at,
		step: JSON.parse(r.step) as Step,
		...(r.player === null ? {} : { by: r.player })
	}));

export function getFight(db: Db, user: SessionUser, id: string): FightView {
	const about = info(db, user, id);
	const steps = stepsOf(db, id);
	const fight = replayFight(steps.map((s) => s.step));
	const version = db.prepare(
		'SELECT MAX(version) AS version FROM character_versions WHERE character_id = ?'
	);
	const versions: Record<string, number> = {};
	for (const { characterId } of fight.combatants)
		versions[characterId] ??= (version.get(characterId) as { version: number }).version;
	return {
		...about,
		fight,
		log: steps.map((s) => ({
			seq: s.seq,
			at: s.at,
			type: s.step.type,
			text: s.step.text,
			...(s.by === undefined ? {} : { by: s.by })
		})),
		versions
	};
}

/** The fight, if it has gone past what the GM has. */
export const fightSince = (db: Db, user: SessionUser, id: string, revision: number) =>
	info(db, user, id).revision === revision ? undefined : getFight(db, user, id);

/** The GM's Bennies between fights. */
export function gmBennies(db: Db): number {
	const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(POOL) as
		{ value: string } | undefined;
	return row ? Number(row.value) : 0;
}
function setGmBennies(db: Db, n: number): void {
	db.prepare(
		'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'
	).run(POOL, String(n));
}

// ---- keeping characters in step ------------------------------------------------

type Kept = Map<string, string | null>;

/** What each kept character's saved state is, given the fight before and after a step. */
function kept(before: Fight, after: Fight): Kept {
	const out: Kept = new Map();
	const now = new Set(after.combatants.map((c) => c.id));
	for (const c of before.combatants)
		if (c.keep && !now.has(c.id)) out.set(c.characterId, toSaved(calmState(c.state), c.profile));
	for (const c of after.combatants) if (c.keep) out.set(c.characterId, toSaved(c.state, c.profile));
	return out;
}
const whoIsIn = (f: Fight): Set<string> =>
	new Set(f.ended ? [] : f.combatants.filter((c) => c.keep).map((c) => c.characterId));

const nameIn = (f: Fight, characterId: string) =>
	f.combatants.find((c) => c.characterId === characterId)?.profile.name ?? 'That character';

/** Take on the characters a fight now keeps, and let go of those it no longer does. */
function setLocks(db: Db, id: string, before: Fight, after: Fight): void {
	const [was, is] = [whoIsIn(before), whoIsIn(after)];
	for (const c of was)
		if (!is.has(c)) db.prepare('DELETE FROM fight_characters WHERE character_id = ?').run(c);
	for (const c of is) {
		if (was.has(c)) continue;
		const other = openFightOf(db, c);
		if (other)
			throw new CharacterError(409, `${nameIn(after, c)} is already in the fight “${other.name}”.`);
		db.prepare('INSERT INTO fight_characters (character_id, fight_id) VALUES (?, ?)').run(c, id);
	}
}

function save(db: Db, user: SessionUser, id: string, before: Fight, after: Fight, states: Kept) {
	setLocks(db, id, before, after);
	for (const [characterId, saved] of states)
		if (savedState(db, characterId) !== saved) writeState(db, user, characterId, saved);
	if (after.pool !== before.pool) setGmBennies(db, after.pool);
	// A note added afterwards does not move the time it ended.
	db.prepare(
		`UPDATE fights SET revision = revision + 1,
			ended_at = CASE WHEN ? THEN COALESCE(ended_at, ?) END WHERE id = ?`
	).run(after.ended ? 1 : 0, Date.now(), id);
}

// ---- doing things ---------------------------------------------------------------

/** A deck shuffled by the server, one card at a time from what is left. */
export function shuffledDeck(): Card[] {
	const deck = [...DECK];
	for (let i = deck.length - 1; i > 0; i--) {
		const j = randomInt(i + 1);
		[deck[i], deck[j]] = [deck[j]!, deck[i]!];
	}
	return deck;
}
const chance = {
	deck: shuffledDeck,
	id: randomUUID,
	die: (sides: number) => randomInt(1, sides + 1)
};

function joiners(db: Db, user: SessionUser, who: z.output<typeof Who>[]): Joiner[] {
	return who.map((w) => {
		const c = getCharacter(db, user, w.characterId);
		const { profile, fighter } = broughtBy(c.doc);
		const pc = c.doc.kind === 'pc';
		if (pc && w.count > 1) throw new CharacterError(400, `There is only one ${c.doc.name}.`);
		const keep = pc || (w.keep && w.count === 1);
		return {
			characterId: c.id,
			version: c.version,
			profile,
			fighter,
			side: w.side,
			count: w.count,
			keep,
			...(keep ? { state: stateOf(db, c.id, profile) } : {})
		};
	});
}

/** Plan a step and save it. The caller holds the transaction. */
export function take(db: Db, user: SessionUser, id: string, ask: Ask): void {
	const steps = stepsOf(db, id);
	const before = replayFight(steps.map((s) => s.step));
	let step: Step;
	try {
		step = planStep(before, ask, chance);
	} catch (err) {
		if (err instanceof FightError) throw new CharacterError(400, err.message);
		throw err;
	}
	const after = applyStep(before, step);
	if (after.combatants.length > MAX_COMBATANTS)
		throw new CharacterError(400, `A fight holds ${MAX_COMBATANTS} combatants at most.`);
	const last = db
		.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM fight_steps WHERE fight_id = ?')
		.get(id) as { seq: number };
	db.prepare('INSERT INTO fight_steps (fight_id, seq, at, by, step) VALUES (?, ?, ?, ?, ?)').run(
		id,
		last.seq + 1,
		Date.now(),
		user.id,
		JSON.stringify(step)
	);
	save(db, user, id, before, after, kept(before, after));
}

/** Without whoever a step was done to: what must be the same whether or not it was taken. */
const others = (f: Fight, id: string) =>
	JSON.stringify({ ...f, combatants: f.combatants.filter((c) => c.id !== id) });

/**
 * A player's step with others after it can be taken out only while it stands alone: nothing since
 * has changed that character, so nothing since can rest on it.
 */
function standsAlone(steps: SavedStep[], at: number, now: Fight, without: Fight): boolean {
	const { step, by } = steps[at]!;
	const id =
		by === undefined
			? undefined
			: step.type === 'change'
				? step.id
				: step.type === 'act' && step.changes.length === 1
					? step.changes[0]!.id
					: undefined;
	if (!id) return false;
	// What it did to the attack on the table is in every step of that attack since.
	const table = (n: number) =>
		JSON.stringify(replayFight(steps.slice(0, n).map((s) => s.step)).matter);
	if (step.type === 'act' && table(at) !== table(at + 1)) return false;
	const left = replayFight(steps.slice(0, at + 1).map((s) => s.step));
	// Where they stand on the map rests on nothing else, and nothing on it.
	const as = (f: Fight) =>
		JSON.stringify({ ...f.combatants.find((c) => c.id === id), at: undefined });
	let f = left;
	for (const s of steps.slice(at + 1)) {
		f = applyStep(f, s.step);
		if (as(f) !== as(left)) return false;
	}
	return others(now, id) === others(without, id);
}

function undo(db: Db, user: SessionUser, id: string, seq?: number): void {
	const steps = stepsOf(db, id);
	const at = seq === undefined ? steps.length - 1 : steps.findIndex((s) => s.seq === seq);
	const last = steps[at];
	if (!last || at === 0) throw new CharacterError(400, 'There is nothing to undo.');
	const before = replayFight(steps.map((s) => s.step));
	const after = replayFight(steps.toSpliced(at, 1).map((s) => s.step));
	if (at !== steps.length - 1 && !standsAlone(steps, at, before, after))
		throw new CharacterError(
			409,
			'Something has happened since that rests on it. Undo back to it, or change it by hand.'
		);
	const states = kept(emptyFight(), after);

	// Whoever this brings back into the fight must be as the fight left them.
	const leftAs = kept(after, before);
	const [was, is] = [whoIsIn(before), whoIsIn(after)];
	for (const c of is)
		if (!was.has(c) && savedState(db, c) !== leftAs.get(c))
			throw new CharacterError(
				409,
				`${nameIn(after, c)} has changed since, so this cannot be undone.`
			);
	// Whoever it takes out again is as they were when they came.
	if (last.step.type === 'join')
		for (const c of last.step.combatants)
			if (c.keep) states.set(c.characterId, toSaved(c.state as PlayState, c.profile));

	db.prepare('UPDATE fight_steps SET undone_at = ? WHERE fight_id = ? AND seq = ?').run(
		Date.now(),
		id,
		last.seq
	);
	save(db, user, id, before, after, states);
}

/** Refused because the fight has gone further; `again` when only players have moved it on. */
export class MovedOn extends CharacterError {
	readonly again: boolean;
	constructor(again: boolean) {
		super(
			409,
			again
				? 'A player has just done something. Look again.'
				: 'The fight has moved on in another window.'
		);
		this.again = again;
	}
}
/** All that has happened since the GM last looked, at step `last`, is what players did. */
function onlyPlayers(db: Db, id: string, base: unknown, last: unknown, now: number): boolean {
	const n = now - Number(base);
	const steps = stepsOf(db, id);
	return (
		n > 0 &&
		steps.length > n &&
		steps.slice(-n).every((s) => s.by !== undefined) &&
		steps.at(-n - 1)!.seq === last
	);
}

/**
 * Do one thing in a fight. `base` is the revision the GM was looking at: another window may have
 * gone further, and what was asked for might then be wrong. `last` is the last step they saw.
 */
export function actInFight(
	db: Db,
	user: SessionUser,
	id: string,
	base: unknown,
	value: unknown,
	last?: unknown
): FightView {
	gmOnly(user);
	const read = FightRequest.safeParse(value);
	if (!read.success) throw new CharacterError(400, 'That cannot be done in a fight.');
	const ask = read.data;
	transaction(db, () => {
		const { revision } = info(db, user, id);
		if (revision !== base) throw new MovedOn(onlyPlayers(db, id, base, last, revision));
		if (ask.type === 'undo') undo(db, user, id, ask.seq);
		else if (ask.type === 'join')
			take(db, user, id, { type: 'join', who: joiners(db, user, ask.who) });
		else if (ask.type === 'change') take(db, user, id, { ...ask, patch: readPatch(ask.patch) });
		else if (ask.type === 'sheet') {
			const c = getCharacter(db, user, ask.characterId);
			take(db, user, id, { ...ask, version: c.version, ...broughtBy(c.doc) });
		} else if (ask.type === 'map') {
			const { blank } = ask;
			const map = ask.id
				? getMap(db, user, ask.id).map
				: blank
					? blankFrom(blank.name || 'Map', blank.w, blank.h, blank.unit)
					: null;
			take(db, user, id, { type: 'map', map });
		} else take(db, user, id, ask);
	});
	return getFight(db, user, id);
}

/** A fight between these, and everyone in the group if one is named. */
export function createFight(
	db: Db,
	user: SessionUser,
	name: string,
	who: Who[],
	groupId?: string
): string {
	gmOnly(user);
	const group = groupId ? getGroup(db, user, groupId) : undefined;
	const clean = name.trim().slice(0, 120) || group?.name;
	if (!clean) throw new CharacterError(400, 'Give the fight a name.');
	const all = new Map<string, Who>();
	const pcs = new Set(listCharacters(db, user).flatMap((c) => (c.doc.kind === 'pc' ? [c.id] : [])));
	for (const m of group?.members ?? [])
		all.set(m.characterId, {
			characterId: m.characterId,
			count: m.count,
			side: pcs.has(m.characterId) ? 'heroes' : 'foes'
		});
	for (const w of who) all.set(w.characterId, w);
	const read = z
		.array(Who)
		.max(60)
		.safeParse([...all.values()]);
	if (!read.success)
		throw new CharacterError(400, `Give a number from 1 to ${MAX_COUNT} of each kind.`);
	if (!read.data.length) throw new CharacterError(400, 'Choose who is in the fight.');

	const id = randomUUID();
	transaction(db, () => {
		db.prepare('INSERT INTO fights (id, name, created_at) VALUES (?, ?, ?)').run(
			id,
			clean,
			Date.now()
		);
		take(db, user, id, { type: 'pool', n: gmBennies(db) });
		take(db, user, id, { type: 'join', who: joiners(db, user, read.data) });
	});
	return id;
}

export function renameFight(db: Db, user: SessionUser, id: string, name: string): void {
	info(db, user, id);
	const clean = name.trim().slice(0, 120);
	if (!clean) throw new CharacterError(400, 'Give the fight a name.');
	db.prepare('UPDATE fights SET name = ? WHERE id = ?').run(clean, id);
}

/** The record of a fight that is over. What it did to the characters stays. */
export function deleteFight(db: Db, user: SessionUser, id: string): void {
	if (info(db, user, id).endedAt === null)
		throw new CharacterError(400, 'End the fight before deleting it.');
	db.prepare('DELETE FROM fights WHERE id = ?').run(id);
	sweep(db);
}

/** A new session: Bennies start again, for everyone and for the GM (SWADE p. 89). */
export function newSession(db: Db, user: SessionUser, pool: number): void {
	gmOnly(user);
	if (!Number.isInteger(pool) || pool < 0 || pool > 99)
		throw new CharacterError(400, 'Give a number of Bennies from 0 to 99.');
	transaction(db, () => {
		resetBennies(db, user);
		for (const f of listFights(db, user))
			if (f.endedAt === null) take(db, user, f.id, { type: 'session', pool });
		setGmBennies(db, pool);
	});
}
