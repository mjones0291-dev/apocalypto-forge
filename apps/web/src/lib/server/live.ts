import { createHash } from 'node:crypto';
import { playerView, replayWatched, type PlayerView, type Watched } from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { CharacterError, gmOnly, isGm } from './characters.ts';
import type { Db } from './db.ts';
import { stepsOf } from './fights.ts';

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
function choose(db: Db, own: ReadonlySet<string>): Watched | undefined {
	const open = db
		.prepare('SELECT id, revision FROM fights WHERE ended_at IS NULL ORDER BY created_at DESC, id')
		.all() as unknown as Open[];
	for (const id of kept.keys()) if (!open.some((f) => f.id === id)) kept.delete(id);
	const shared = open.map((f) => watched(db, f.id, f.revision)).filter((w) => w.fight.shared);
	return shared.find((w) => w.fight.combatants.some((c) => own.has(c.characterId))) ?? shared[0];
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

export function liveFight(db: Db, user: SessionUser, of?: string): Live {
	// The GM sees it as a player with nobody in it does.
	const own = new Set(
		isGm(user)
			? []
			: (
					db
						.prepare(
							"SELECT id FROM characters WHERE owner_id = ? AND kind = 'pc' AND deleted_at IS NULL"
						)
						.all(user.id) as unknown as { id: string }[]
				).map((r) => r.id)
	);
	const found = of ? preview(db, user, of) : choose(db, own);
	const view = found ? playerView(found, own) : null;
	return {
		key: createHash('sha256').update(JSON.stringify(view)).digest('base64url').slice(0, 22),
		view
	};
}
