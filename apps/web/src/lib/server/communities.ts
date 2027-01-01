import { randomInt } from 'node:crypto';
import {
	acceptDraft,
	amendDraft,
	applyCommunityStep,
	beginDraft,
	BREAKDOWNS,
	byHand,
	checkFigures,
	CommunityError,
	DECK,
	dieNow,
	MAINSTAY_NAMES,
	MAINSTAYS,
	MEASURE_NAMES,
	MEASURES,
	outcomeOfDraft,
	replayCommunity,
	shortageText,
	type Amendment,
	type ByHand,
	type Community,
	type CommunityChance,
	type CommunityDraft,
	type CommunityOutcome,
	type CommunityStep,
	type DraftKind,
	type Figures,
	type Month
} from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { CharacterError, gmOnly, isGm } from './characters.ts';
import { transaction, type Db } from './db.ts';
import { getEntry } from './world.ts';

/**
 * Community sheets (Rules Reference, Section 15), run by the GM. A sheet belongs to a place and is
 * the list of its steps, so that the last can always be undone. A roll waits as a draft, its dice
 * already thrown and saved, until the GM accepts it. Players get what `seenOf` makes and no more.
 */
interface Row {
	start: string;
	draft: string | null;
	gm_notes: string;
	shared: number;
	revision: number;
}
interface SavedStep {
	seq: number;
	at: number;
	step: CommunityStep;
}

const MAX_NOTE = 2000;
const MAX_NOTES = 60_000;

function rowOf(db: Db, id: string): Row | undefined {
	return db
		.prepare('SELECT start, draft, gm_notes, shared, revision FROM communities WHERE entry_id = ?')
		.get(id) as unknown as Row | undefined;
}
const stepsOf = (db: Db, id: string): SavedStep[] =>
	(
		db
			.prepare(
				'SELECT seq, at, step FROM community_steps WHERE entry_id = ? AND undone_at IS NULL ORDER BY seq'
			)
			.all(id) as unknown as { seq: number; at: number; step: string }[]
	).map((r) => ({ seq: r.seq, at: r.at, step: JSON.parse(r.step) as CommunityStep }));

const replay = (row: Row, steps: SavedStep[]): Community =>
	replayCommunity(
		JSON.parse(row.start) as Figures,
		steps.map((s) => s.step)
	);

/** The engine's refusals are in words for the GM. */
function told<T>(work: () => T): T {
	try {
		return work();
	} catch (err) {
		if (err instanceof CommunityError) throw new CharacterError(400, err.message);
		throw err;
	}
}

const chance: CommunityChance = {
	die: (sides) => randomInt(1, sides + 1),
	card: () => DECK[randomInt(DECK.length)]!
};

// ---- what players see -------------------------------------------------------------

export interface SeenCommunity {
	id: string;
	name: string;
	population: number;
	food: number;
	limit: number;
	/** The die now, and the one it goes back to when a strain is over. */
	dice: { id: string; name: string; now: number; usually?: number }[];
	trade: { road: boolean; agreements: string[]; out: string[] };
	fields: number;
	scrap: number;
	shortages: { id: number; text: string; effect?: string }[];
	lasting: { id: number; label: string; detail?: string }[];
	works: { id: number; name: string; weeks?: number; feeds: boolean }[];
	pledges: { id: number; by: 'community' | 'others'; text: string }[];
	weeksOut: number;
	months: Month[];
	history: { month: boolean; title: string; lines: string[]; note?: string }[];
}

/** Built field by field, so that nothing new on a sheet reaches players until it is added here. */
function seenOf(id: string, name: string, c: Community, steps: SavedStep[]): SeenCommunity {
	return {
		id,
		name,
		population: c.population,
		food: c.food,
		limit: c.limit,
		dice: MEASURES.map((m) => ({
			id: m,
			name: MEASURE_NAMES[m],
			now: dieNow(c, m),
			...(dieNow(c, m) === c[m] ? {} : { usually: c[m] })
		})),
		trade: {
			road: c.road,
			agreements: [...c.agreements],
			out: MAINSTAYS.filter((m) => c.out[m]).map((m) => MAINSTAY_NAMES[m])
		},
		fields: c.fields,
		scrap: c.scrap,
		shortages: c.shortages.map((s) => {
			const effect = s.item === undefined ? undefined : BREAKDOWNS[s.item]?.effect;
			return { id: s.id, text: shortageText(s), ...(effect ? { effect } : {}) };
		}),
		lasting: c.lasting.map((l) => ({
			id: l.id,
			label: l.label,
			...(l.detail ? { detail: l.detail } : {})
		})),
		works: c.works.map((w) => ({
			id: w.id,
			name: w.name,
			feeds: w.feeds,
			...(w.weeks === undefined ? {} : { weeks: w.weeks })
		})),
		pledges: c.pledges.map((p) => ({ id: p.id, by: p.by, text: p.text })),
		weeksOut: c.weeksOut,
		months: c.months.map((m) => ({
			label: m.label,
			food: m.food,
			...(m.trade ? { trade: m.trade } : {}),
			...(m.growth ? { growth: m.growth } : {}),
			...(m.card ? { card: m.card } : {})
		})),
		history: steps.map(({ step }) => ({
			month: step.kind === 'month',
			title: step.title,
			lines: [...step.lines],
			...(step.note ? { note: step.note } : {})
		}))
	};
}

/** Names of places whose sheet the players see: both the place and its sheet must be shared. */
export function listSheets(
	db: Db,
	user: SessionUser,
	asPlayer = false
): { id: string; name: string }[] {
	return (
		db
			.prepare(
				`SELECT w.id, w.name FROM communities c JOIN world_entries w ON w.id = c.entry_id
				 WHERE w.deleted_at IS NULL AND (:all = 1 OR (w.shared = 1 AND c.shared = 1))
				 ORDER BY w.name COLLATE NOCASE, w.id`
			)
			.all({ all: isGm(user) && !asPlayer ? 1 : 0 }) as unknown as { id: string; name: string }[]
	).map((r) => ({ ...r }));
}

/** One the players have not been shown is reported as missing, whatever it is that is not shared. */
export function seenCommunity(db: Db, id: string): SeenCommunity {
	const entry = db
		.prepare(
			`SELECT w.name FROM communities c JOIN world_entries w ON w.id = c.entry_id
			 WHERE w.id = ? AND w.deleted_at IS NULL AND w.shared = 1 AND c.shared = 1`
		)
		.get(id) as { name: string } | undefined;
	if (!entry) throw new CharacterError(404, 'No such community sheet.');
	const steps = stepsOf(db, id);
	return seenOf(id, entry.name, replay(rowOf(db, id)!, steps), steps);
}

// ---- the GM's view ------------------------------------------------------------------

export interface CommunityView {
	name: string;
	/** Players see the place itself; without that they see no sheet either. */
	placeShared: boolean;
	shared: boolean;
	revision: number;
	gmNotes: string;
	state: Community;
	/** The sheet as players would have it, to draw it the same way. */
	sheet: SeenCommunity;
	draft?: { kind: DraftKind; outcome: CommunityOutcome; other?: { value: number; reason: string } };
	/** The GM's own notes on what has happened, by its place in the history. */
	asides: Record<number, string>;
	canUndo: boolean;
}

/** Undefined when the place has no sheet yet. */
export function getCommunity(db: Db, user: SessionUser, id: string): CommunityView | undefined {
	const entry = getEntry(db, user, id);
	const row = rowOf(db, id);
	if (!row) return undefined;
	const steps = stepsOf(db, id);
	const state = replay(row, steps);
	const draft = row.draft ? (JSON.parse(row.draft) as CommunityDraft) : undefined;
	return {
		name: entry.name,
		placeShared: entry.shared,
		shared: row.shared === 1,
		revision: row.revision,
		gmNotes: row.gm_notes,
		state,
		sheet: seenOf(id, entry.name, state, steps),
		...(draft
			? {
					draft: {
						kind: draft.kind,
						outcome: outcomeOfDraft(state, draft),
						...(draft.other ? { other: draft.other } : {})
					}
				}
			: {}),
		asides: Object.fromEntries(
			steps.flatMap((s, i) => (s.step.gmNote ? [[i, s.step.gmNote]] : []))
		),
		canUndo: steps.length > 0
	};
}

/** The roll that waits, for reading a form against. */
export function draftOutcome(db: Db, user: SessionUser, id: string): CommunityOutcome {
	const outcome = getCommunity(db, user, id)?.draft?.outcome;
	if (!outcome) throw new CharacterError(409, 'There is no roll waiting. Load the page again.');
	return outcome;
}

// ---- doing things ---------------------------------------------------------------------

export function startSheet(db: Db, user: SessionUser, id: string, figures: Figures): void {
	const entry = getEntry(db, user, id);
	if (entry.kind !== 'place') throw new CharacterError(400, 'Only a place has a community sheet.');
	const start = told(() =>
		checkFigures({
			...figures,
			agreements: [...new Set(figures.agreements.map((a) => a.trim()).filter(Boolean))]
		})
	);
	if (rowOf(db, id)) throw new CharacterError(409, `${entry.name} has a sheet already.`);
	db.prepare('INSERT INTO communities (entry_id, start, created_at) VALUES (?, ?, ?)').run(
		id,
		JSON.stringify(start),
		Date.now()
	);
}

interface Open {
	row: Row;
	steps: SavedStep[];
	state: Community;
	draft?: CommunityDraft;
}
/**
 * Change a sheet as it was at `base`: another window may have gone further, and what was asked
 * for might then be wrong.
 */
function change<T>(db: Db, user: SessionUser, id: string, base: number, work: (o: Open) => T): T {
	getEntry(db, user, id);
	return transaction(db, () => {
		const row = rowOf(db, id);
		if (!row) throw new CharacterError(404, 'No such community sheet.');
		if (row.revision !== base)
			throw new CharacterError(409, 'The sheet has changed in another window. Look again.');
		const steps = stepsOf(db, id);
		const out = told(() =>
			work({
				row,
				steps,
				state: replay(row, steps),
				...(row.draft ? { draft: JSON.parse(row.draft) as CommunityDraft } : {})
			})
		);
		db.prepare('UPDATE communities SET revision = revision + 1 WHERE entry_id = ?').run(id);
		return out;
	});
}
const keepDraft = (db: Db, id: string, draft: CommunityDraft | null) =>
	db
		.prepare('UPDATE communities SET draft = ? WHERE entry_id = ?')
		.run(draft && JSON.stringify(draft), id);

function take(db: Db, user: SessionUser, id: string, state: Community, step: CommunityStep): void {
	if ((step.note?.length ?? 0) > MAX_NOTE || (step.gmNote?.length ?? 0) > MAX_NOTE)
		throw new CharacterError(400, 'That note is too long.');
	// It must hold before it is kept.
	applyCommunityStep(state, step);
	const last = db
		.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM community_steps WHERE entry_id = ?')
		.get(id) as { seq: number };
	db.prepare(
		'INSERT INTO community_steps (entry_id, seq, at, by, step) VALUES (?, ?, ?, ?, ?)'
	).run(id, last.seq + 1, Date.now(), user.id, JSON.stringify(step));
}
// ---- the passing of time ----------------------------------------------------------------

/** Steps as an advance of the clock adds them, and takes them off again: see `outside.ts`. */
export interface AddedSteps {
	steps: { seq: number; step: CommunityStep }[];
}
export interface SheetNow {
	name: string;
	state: Community;
	steps: CommunityStep[];
	revision: number;
	/** A roll is waiting on it. */
	waiting: boolean;
	/** The number of the last step that stands, and the one a new step gets. */
	last: number;
	next: number;
}
/** Undefined once the sheet has been removed. */
export function sheetNow(db: Db, id: string): SheetNow | undefined {
	const row = rowOf(db, id);
	if (!row) return undefined;
	const steps = stepsOf(db, id);
	const { name } = db.prepare('SELECT name FROM world_entries WHERE id = ?').get(id) as {
		name: string;
	};
	const { seq } = db
		.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM community_steps WHERE entry_id = ?')
		.get(id) as { seq: number };
	return {
		name,
		state: replay(row, steps),
		steps: steps.map((s) => s.step),
		revision: row.revision,
		waiting: row.draft !== null,
		last: steps.at(-1)?.seq ?? 0,
		next: seq + 1
	};
}
export function putSteps(db: Db, user: SessionUser, id: string, added: AddedSteps): void {
	const put = db.prepare(
		`INSERT INTO community_steps (entry_id, seq, at, by, step) VALUES (?, ?, ?, ?, ?)
		 ON CONFLICT (entry_id, seq) DO UPDATE SET undone_at = NULL`
	);
	for (const { seq, step } of added.steps)
		put.run(id, seq, Date.now(), user.id, JSON.stringify(step));
	db.prepare('UPDATE communities SET revision = revision + 1 WHERE entry_id = ?').run(id);
}
/** Those already undone on the sheet itself stay undone. */
export function takeSteps(db: Db, id: string, added: AddedSteps): void {
	const off = db.prepare(
		`UPDATE community_steps SET undone_at = ?
		 WHERE entry_id = ? AND seq = ? AND undone_at IS NULL`
	);
	for (const { seq } of added.steps) off.run(Date.now(), id, seq);
	db.prepare('UPDATE communities SET revision = revision + 1 WHERE entry_id = ?').run(id);
}

/** A roll was made on the sheet as it stood, so nothing else changes it meanwhile. */
function noDraft(o: Open): void {
	if (o.draft)
		throw new CharacterError(409, 'A roll is waiting: accept it or drop it before anything else.');
}

export function changeByHand(
	db: Db,
	user: SessionUser,
	id: string,
	base: number,
	ask: ByHand,
	gmNote = ''
): void {
	change(db, user, id, base, (o) => {
		noDraft(o);
		take(db, user, id, o.state, byHand(o.state, ask, gmNote));
	});
}

export function beginRoll(
	db: Db,
	user: SessionUser,
	id: string,
	base: number,
	kind: DraftKind,
	of?: number,
	luck = chance
): void {
	change(db, user, id, base, (o) => {
		noDraft(o);
		keepDraft(db, id, beginDraft(o.state, kind, luck, of));
	});
}

const waiting = (o: Open): CommunityDraft => {
	if (!o.draft) throw new CharacterError(409, 'There is no roll waiting. Load the page again.');
	return o.draft;
};
export function amendRoll(
	db: Db,
	user: SessionUser,
	id: string,
	base: number,
	amendment: Amendment,
	luck = chance
): void {
	change(db, user, id, base, (o) =>
		keepDraft(db, id, amendDraft(o.state, waiting(o), amendment, luck))
	);
}

/** What the GM was shown: every die and card thrown, and every question asked. */
function shown(c: Community, d: CommunityDraft): Set<string> {
	return new Set([
		...Object.entries(d.dice).flatMap(([key, t]) => t.faces.map((_, i) => `die ${key} ${i}`)),
		...Object.keys(d.cards).map((key) => `card ${key}`),
		...outcomeOfDraft(c, d).questions.map((q) => `question ${q.key}`)
	]);
}

/**
 * Take what the form says and accept the outcome. If that brings dice or questions nobody has
 * seen, or leaves something to answer, the roll goes on waiting instead, and this says false.
 */
export function acceptRoll(
	db: Db,
	user: SessionUser,
	id: string,
	base: number,
	amendment: Amendment,
	words: { note?: string; gmNote?: string } = {},
	luck = chance
): boolean {
	return change(db, user, id, base, (o) => {
		const was = waiting(o);
		const draft = amendDraft(o.state, was, amendment, luck);
		const before = shown(o.state, was);
		const news = [...shown(o.state, draft)].some((x) => !before.has(x));
		if (news || outcomeOfDraft(o.state, draft).open.length) {
			keepDraft(db, id, draft);
			return false;
		}
		take(db, user, id, o.state, acceptDraft(o.state, draft, words));
		keepDraft(db, id, null);
		return true;
	});
}

export function dropRoll(db: Db, user: SessionUser, id: string, base: number): void {
	change(db, user, id, base, (o) => {
		waiting(o);
		keepDraft(db, id, null);
	});
}

export function undoLast(db: Db, user: SessionUser, id: string, base: number): void {
	change(db, user, id, base, (o) => {
		noDraft(o);
		const last = o.steps.at(-1);
		if (!last) throw new CharacterError(400, 'There is nothing to undo.');
		db.prepare('UPDATE community_steps SET undone_at = ? WHERE entry_id = ? AND seq = ?').run(
			Date.now(),
			id,
			last.seq
		);
	});
}

export function shareSheet(db: Db, user: SessionUser, id: string, on: boolean): void {
	getEntry(db, user, id);
	db.prepare('UPDATE communities SET shared = ? WHERE entry_id = ?').run(on ? 1 : 0, id);
}

export function saveSheetNotes(
	db: Db,
	user: SessionUser,
	id: string,
	base: number,
	notes: string
): void {
	const text = notes.replace(/\r\n?/g, '\n').trim();
	if (text.length > MAX_NOTES) throw new CharacterError(400, 'Those notes are too long.');
	change(db, user, id, base, () =>
		db.prepare('UPDATE communities SET gm_notes = ? WHERE entry_id = ?').run(text, id)
	);
}

/** Only one on which nothing has happened, so that no history is ever lost. */
export function removeSheet(db: Db, user: SessionUser, id: string): void {
	gmOnly(user);
	transaction(db, () => {
		const row = rowOf(db, id);
		if (!row) throw new CharacterError(404, 'No such community sheet.');
		if (row.draft || stepsOf(db, id).length)
			throw new CharacterError(400, 'Undo what has happened on the sheet before removing it.');
		db.prepare('DELETE FROM communities WHERE entry_id = ?').run(id);
	});
}
