import { createHash } from 'node:crypto';
import {
	FightError,
	playerAsk,
	PlayerRequest,
	playerView,
	replayWatched,
	type Ask,
	type FightMap,
	type PlayerView,
	type Watched
} from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { CharacterError, gmOnly, isGm } from './characters.ts';
import { transaction, type Db } from './db.ts';
import { stepsOf, take } from './fights.ts';

/**
 * The fight as players follow it. What is sent is picked by `playerView`; nothing else of a fight
 * leaves here, its name and the number of its steps included.
 */
export interface Live {
	/**
	 * Stands for exactly what this user was sent. A count of steps would not do: it would go up
	 * when someone hidden acts.
	 */
	key: string;
	/** Nothing when there is no fight for them to follow. */
	view: PlayerView | null;
	/**
	 * For each character of theirs, what stands for how it is now. A request comes with the one the
	 * player was looking at, so nothing is done twice, or to what is no longer so.
	 */
	stamps: Record<string, string>;
	/** Those of the rest of the party whose sheets this user may open. */
	sheets: string[];
	/** Only in the GM's preview: whether the player's own page is showing this fight now. */
	follows?: boolean;
}
/** Somebody with a character in a fight, for the GM to see it as they do. */
export interface Watcher {
	id: string;
	name: string;
	characters: string[];
}

const digest = (value: unknown) =>
	createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 22);

function toLive(db: Db, view: PlayerView | null): Live {
	const stamps = Object.fromEntries(
		(view?.mine ?? []).map((m) => {
			const turn = view!.turns.find((t) => t.who.some((c) => c.id === m.id));
			return [
				m.id,
				digest([
					view!.round,
					turn?.card,
					m.state,
					m.hits,
					m.owed,
					m.roll,
					m.acts,
					m.loading,
					m.attack,
					m.posture,
					m.hold,
					m.tries
				])
			];
		})
	);
	const shared = db.prepare(
		"SELECT 1 FROM characters WHERE id = ? AND visibility = 'party' AND kind = 'pc' AND deleted_at IS NULL"
	);
	const sheets = (view?.party ?? []).map((m) => m.characterId).filter((id) => shared.get(id));
	return { key: digest([view, sheets]), view, stamps, sheets };
}

/** Open fights as last worked out, so that a table of phones does not replay each one every time. */
const kept = new Map<string, { revision: number; watched: Watched }>();

function watched(db: Db, id: string, revision: number): Watched {
	const had = kept.get(id);
	if (had?.revision === revision) return had.watched;
	const now = replayWatched(stepsOf(db, id).map((s) => s.step));
	kept.set(id, { revision, watched: now });
	return now;
}

interface Open {
	id: string;
	revision: number;
}

/** The fight to show: one with a character of theirs in it, or else the newest. */
function choose(db: Db, own: ReadonlySet<string>): { id: string; watched: Watched } | undefined {
	const open = db
		.prepare('SELECT id, revision FROM fights WHERE ended_at IS NULL ORDER BY created_at DESC, id')
		.all() as unknown as Open[];
	for (const id of kept.keys()) if (!open.some((f) => f.id === id)) kept.delete(id);
	const shared = open
		.map((f) => ({ id: f.id, watched: watched(db, f.id, f.revision) }))
		.filter((w) => w.watched.fight.shared);
	return (
		shared.find((w) => w.watched.fight.combatants.some((c) => own.has(c.characterId))) ?? shared[0]
	);
}

/** One fight as players would see it, shared with them yet or not: for its GM. */
function preview(db: Db, user: SessionUser, id: string): Watched | undefined {
	gmOnly(user);
	const row = db
		.prepare('SELECT id, revision FROM fights WHERE id = ? AND ended_at IS NULL')
		.get(id) as unknown as Open | undefined;
	if (!row) throw new CharacterError(404, 'No such fight, or it is over.');
	return watched(db, row.id, row.revision);
}

const pcsOf = (db: Db, userId: string): Set<string> =>
	new Set(
		(
			db
				.prepare(
					"SELECT id FROM characters WHERE owner_id = ? AND kind = 'pc' AND deleted_at IS NULL"
				)
				.all(userId) as unknown as { id: string }[]
		).map((r) => r.id)
	);
/** The GM sees a fight as a player with nobody in it does. */
const ownedBy = (db: Db, user: SessionUser): Set<string> =>
	isGm(user) ? new Set() : pcsOf(db, user.id);

/** The players with characters in a fight, for its GM. */
export function watchersOf(db: Db, user: SessionUser, of: string): Watcher[] {
	const { fight } = preview(db, user, of)!;
	const pcs = fight.combatants.filter((c) => c.profile.kind === 'pc');
	const players = db
		.prepare(
			"SELECT id, display_name AS name FROM users WHERE role = 'player' ORDER BY display_name COLLATE NOCASE"
		)
		.all() as unknown as { id: string; name: string }[];
	return players.flatMap(({ id, name }) => {
		const own = pcsOf(db, id);
		const characters = pcs.filter((c) => own.has(c.characterId)).map((c) => c.profile.name);
		return characters.length ? [{ id, name, characters }] : [];
	});
}

/** `of` and `as` are the GM's: one fight, exactly as the page of this player shows it. */
export function liveFight(db: Db, user: SessionUser, of?: string, as?: string): Live {
	if (of) {
		const found = preview(db, user, of)!;
		const own = as ? pcsOf(db, as) : new Set<string>();
		const live = toLive(db, playerView(found, own));
		const follows = choose(db, own)?.id === of;
		return { ...live, key: `${live.key}${follows ? '' : '-'}`, follows };
	}
	const own = ownedBy(db, user);
	const found = choose(db, own)?.watched;
	return toLive(db, found ? playerView(found, own) : null);
}

/**
 * The map as it is now in the fight that `liveFight` shows, if players are shown it: what they may
 * see of its picture goes by this, whatever they ask for.
 */
export function mapShownTo(db: Db, user: SessionUser, of?: string): FightMap | undefined {
	const found = of ? preview(db, user, of) : choose(db, ownedBy(db, user))?.watched;
	return found?.fight.mapShown ? found.fight.map : undefined;
}

/** The character is not as the player had it: here is how it is. */
export class Stale extends CharacterError {
	constructor() {
		super(409, 'Something changed just before that, so nothing was done. Look again.');
	}
}

/**
 * Do something in the fight with a character of the player's own. It takes effect at once, and the
 * GM can undo it. What is refused is told in words for players: the GM's would name who is hidden.
 */
export function playInFight(
	db: Db,
	user: SessionUser,
	id: unknown,
	stamp: unknown,
	value: unknown
): Live {
	const read = PlayerRequest.safeParse(value);
	if (!read.success || typeof id !== 'string')
		throw new CharacterError(400, 'That cannot be done in a fight.');
	transaction(db, () => {
		const own = ownedBy(db, user);
		const found = choose(db, own);
		const now = toLive(db, found ? playerView(found.watched, own) : null);
		if (!found || !Object.hasOwn(now.stamps, id))
			throw new CharacterError(403, 'That is not a character of yours in this fight.');
		if (now.stamps[id] !== stamp) throw new Stale();
		let ask: Ask;
		try {
			ask = playerAsk(found.watched, own, id, read.data);
		} catch (err) {
			if (err instanceof FightError) throw new CharacterError(400, err.message);
			throw err;
		}
		try {
			take(db, user, found.id, ask);
		} catch (err) {
			if (err instanceof CharacterError)
				throw new CharacterError(err.status, 'That cannot be done now. Ask the GM.');
			throw err;
		}
	});
	return liveFight(db, user);
}
