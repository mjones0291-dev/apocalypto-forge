import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { CharacterDoc, evaluate, formatToughness, paceUnder, RANK_NAMES } from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { transaction, type Db } from './db.ts';
import { keepsSettled, playerEdit, PolicyError, type Status } from './policy.ts';
import { rules, RULESET_ID } from './ruleset.ts';

export type { Status } from './policy.ts';
/** `party` is shown to every player; anything else only to its owner and the GM. */
export type Visibility = 'owner' | 'party' | 'gm';

/** A refusal the user should see, with the HTTP status that fits it. */
export class CharacterError extends Error {
	constructor(
		readonly status: 400 | 403 | 404 | 409 | 413 | 429 | 503 | 507,
		message: string
	) {
		super(message);
	}
}

interface Row {
	id: string;
	owner_id: string;
	owner_name: string;
	owner_role: SessionUser['role'];
	kind: CharacterDoc['kind'];
	name: string;
	visibility: Visibility;
	status: Status;
	veteran: string | null;
	updated_at: number;
	settled_version: number;
	version: number;
	document: string;
}

export interface Character {
	id: string;
	ownerId: string;
	ownerName: string;
	ownerRole: SessionUser['role'];
	visibility: Visibility;
	status: Status;
	veteran: string | null;
	updatedAt: number;
	/** The version whose settled part (`setAdvances`) a player may not change. */
	settledVersion: number;
	version: number;
	doc: CharacterDoc;
}

const SELECT = `SELECT c.id, c.owner_id, u.display_name AS owner_name, u.role AS owner_role, c.kind, c.name, c.visibility,
	c.status, c.veteran, c.updated_at, c.settled_version, v.version, v.document
	FROM characters c JOIN users u ON u.id = c.owner_id
	JOIN character_versions v ON v.character_id = c.id
		AND v.version = (SELECT MAX(version) FROM character_versions WHERE character_id = c.id)
	WHERE c.deleted_at IS NULL`;

function toCharacter(r: Row): Character {
	return {
		id: r.id,
		ownerId: r.owner_id,
		ownerName: r.owner_name,
		ownerRole: r.owner_role,
		visibility: r.visibility,
		status: r.status,
		veteran: r.veteran,
		updatedAt: r.updated_at,
		settledVersion: r.settled_version,
		version: r.version,
		doc: CharacterDoc.parse(JSON.parse(r.document))
	};
}

export const isGm = (u: SessionUser) => u.role === 'gm';

// ---- reading ----------------------------------------------------------------

/**
 * The GM sees every character. A player sees their own, and any that its
 * player has shared or the GM has shown, NPCs and monsters included.
 */
export function listCharacters(db: Db, user: SessionUser): Character[] {
	const rows = isGm(user)
		? db.prepare(`${SELECT} ORDER BY c.name COLLATE NOCASE`).all()
		: db
				.prepare(
					`${SELECT} AND (c.owner_id = ? OR c.visibility = 'party')
					 ORDER BY c.name COLLATE NOCASE`
				)
				.all(user.id);
	return (rows as unknown as Row[]).map((r) => asSeenBy(user, toCharacter(r)));
}

/** A character the user may see. One the user may not see is reported as missing. */
export function getCharacter(db: Db, user: SessionUser, id: string): Character {
	const row = db.prepare(`${SELECT} AND c.id = ?`).get(id) as unknown as Row | undefined;
	if (!row || !(isGm(user) || row.owner_id === user.id || row.visibility === 'party'))
		throw new CharacterError(404, 'No such character.');
	return asSeenBy(user, toCharacter(row));
}

/**
 * Ties, notes and where an NPC is from are for its owner and the GM, and an NPC's may rest on the
 * GM's notes on the setting. They are left out here, so that no page can send them to anyone else.
 */
function asSeenBy(user: SessionUser, c: Character): Character {
	if (canEdit(user, c)) return c;
	const doc = { ...c.doc };
	delete doc.ties;
	delete doc.notes;
	delete doc.source;
	return { ...c, doc };
}

/** The document as it stood when its settled part was settled. */
export function settledDoc(db: Db, c: Character): CharacterDoc {
	return c.settledVersion === c.version ? c.doc : versionDoc(db, c.id, c.settledVersion);
}

export function versionDoc(db: Db, id: string, version: number): CharacterDoc {
	const row = db
		.prepare('SELECT document FROM character_versions WHERE character_id = ? AND version = ?')
		.get(id, version) as { document: string } | undefined;
	if (!row) throw new CharacterError(404, 'No such version.');
	return CharacterDoc.parse(JSON.parse(row.document));
}

export function canEdit(user: SessionUser, c: Character): boolean {
	return isGm(user) || c.ownerId === user.id;
}

/** A character the user may change: the owner's own, or any for the GM. */
function editable(db: Db, user: SessionUser, id: string): Character {
	const c = getCharacter(db, user, id);
	if (!canEdit(user, c))
		throw new CharacterError(403, 'Only the owner and the GM can change this character.');
	return c;
}

export function gmOnly(user: SessionUser): void {
	if (!isGm(user)) throw new CharacterError(403, 'Only the GM can do that.');
}

/** What the roster shows of a character. */
export function summarize(c: Character) {
	const ev = evaluate(c.doc, rules);
	const count = (s: string) => ev.issues.filter((i) => i.severity === s).length;
	const taken = ev.state.advances;
	const kept = (stat: 'pace' | 'parry' | 'toughness') =>
		c.doc.overrides.find((o) => o.stat === stat)?.value;
	return {
		id: c.id,
		name: c.doc.name,
		kind: c.doc.kind,
		ownerId: c.ownerId,
		ownerName: c.ownerName,
		ownerRole: c.ownerRole,
		visibility: c.visibility,
		status: c.status,
		updatedAt: c.updatedAt,
		rank: RANK_NAMES[ev.state.rank],
		advances: taken,
		openAdvances: Math.max(0, (c.doc.targetAdvances ?? taken) - taken),
		errors: count('error'),
		approvals: count('approval'),
		// For the GM's list of NPCs and monsters.
		wildCard: c.doc.wildCard,
		pace: paceUnder(kept('pace') ?? ev.derived.pace, ev.burden),
		parry: kept('parry') ?? ev.derived.parry,
		toughness: String(kept('toughness') ?? formatToughness(ev.derived))
	};
}
export type Summary = ReturnType<typeof summarize>;

export interface VersionInfo {
	version: number;
	createdAt: number;
	by: string;
}

export function listVersions(db: Db, user: SessionUser, id: string): VersionInfo[] {
	editable(db, user, id);
	const rows = db
		.prepare(
			`SELECT v.version, v.created_at, u.display_name FROM character_versions v
			 JOIN users u ON u.id = v.created_by WHERE v.character_id = ? ORDER BY v.version DESC`
		)
		.all(id) as unknown as { version: number; created_at: number; display_name: string }[];
	return rows.map((r) => ({ version: r.version, createdAt: r.created_at, by: r.display_name }));
}

// ---- writing ----------------------------------------------------------------

function parseDoc(input: unknown): CharacterDoc {
	const parsed = CharacterDoc.safeParse(input);
	if (!parsed.success) {
		const i = parsed.error.issues[0];
		throw new CharacterError(
			400,
			`The character could not be read${i ? `: ${i.path.join('.')} ${i.message}` : ''}.`
		);
	}
	if (parsed.data.ruleset !== RULESET_ID)
		throw new CharacterError(400, `Unknown ruleset "${parsed.data.ruleset}".`);
	return parsed.data;
}

function insertVersion(
	db: Db,
	user: SessionUser,
	id: string,
	version: number,
	doc: CharacterDoc
): void {
	const now = Date.now();
	db.prepare(
		'INSERT INTO character_versions (character_id, version, document, created_by, created_at) VALUES (?, ?, ?, ?, ?)'
	).run(id, version, JSON.stringify(doc), user.id, now);
	db.prepare('UPDATE characters SET name = ?, kind = ?, updated_at = ? WHERE id = ?').run(
		doc.name,
		doc.kind,
		now,
		id
	);
}

/** An account to own a character. An NPC or monster is always the GM's. */
function requireOwner(db: Db, id: string, kind: CharacterDoc['kind']): void {
	const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
		{ role: string; removed_at?: number | null } | undefined;
	if (!u || u.removed_at) throw new CharacterError(400, 'No such account.');
	if (kind !== 'pc' && u.role !== 'gm')
		throw new CharacterError(400, 'An NPC or monster stays with the GM.');
}

/** Put a document the server made (a template or a blank) on the roster. */
export function createCharacter(
	db: Db,
	user: SessionUser,
	input: CharacterDoc,
	opts: { ownerId?: string; veteran?: string } = {}
): string {
	const doc = parseDoc(input);
	const ownerId = opts.ownerId ?? user.id;
	if (ownerId !== user.id || doc.kind !== 'pc') gmOnly(user);
	requireOwner(db, ownerId, doc.kind);
	const id = randomUUID();
	const now = Date.now();
	transaction(db, () => {
		db.prepare(
			`INSERT INTO characters (id, owner_id, kind, name, ruleset_id, veteran, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
		).run(id, ownerId, doc.kind, doc.name, doc.ruleset, opts.veteran ?? null, now, now);
		insertVersion(db, user, id, 1, doc);
	});
	return id;
}

/**
 * A blank character to build step by step. `advances` is the level it starts out aiming for; the
 * builder can change it at any time.
 */
export function blankCharacter(
	name: string,
	kind: 'pc' | 'npc' = 'pc',
	advances = 0
): CharacterDoc {
	return parseDoc({
		schema: 1,
		ruleset: RULESET_ID,
		name,
		kind,
		wildCard: kind === 'pc',
		targetAdvances: advances,
		build: {
			mode: 'ledger',
			creation: {
				attributes: { agility: 4, smarts: 4, spirit: 4, strength: 4, vigor: 4 },
				coreSkill: 'driving',
				skills: []
			}
		}
	});
}

/**
 * Save a new version over `base`. Any document that reads may be saved, legal or not, so work in
 * progress is never lost; submitting is what requires a legal one.
 */
export function saveCharacter(
	db: Db,
	user: SessionUser,
	id: string,
	base: number,
	input: unknown
): Character {
	const next = parseDoc(input);
	return transaction(db, () => {
		const c = editable(db, user, id);
		if (c.version !== base)
			throw new CharacterError(
				409,
				'This character was changed elsewhere since you opened it. Reload to see the newer version.'
			);
		// A sheet may turn from NPC to monster, but a player character stays one.
		if ((c.doc.kind === 'pc') !== (next.kind === 'pc') && isGm(user))
			throw new CharacterError(400, 'A player character and an NPC cannot change places.');
		const settled = settledDoc(db, c);
		let doc = next;
		if (!isGm(user)) {
			try {
				doc = playerEdit(c.doc, next, c.status, settled, c.veteran !== null);
			} catch (err) {
				if (err instanceof PolicyError) throw new CharacterError(403, err.message);
				throw err;
			}
		} else if (!isDeepStrictEqual(next.augmentations, c.doc.augmentations)) {
			// The GM has settled the implants, so nothing is being asked for any more.
			doc = { ...next };
			delete doc.implantsAsked;
		}
		const legal = evaluate(doc, rules).ok;
		if (c.status === 'approved' && !isGm(user) && !legal)
			throw new CharacterError(403, 'That needs the GM: an approved character must stay legal.');
		insertVersion(db, user, id, base + 1, doc);
		// When the GM changes what was settled, it is settled as the GM now has it.
		const n = doc.setAdvances;
		if (isGm(user) && (n !== c.doc.setAdvances || !keepsSettled(settled, doc, n ?? 0)))
			settleAt(db, id, base + 1);
		// A player's change takes a submitted character back; the GM's own leaves it where it is.
		if (c.status === 'submitted' && !isGm(user)) setStatus(db, id, 'draft');
		if (c.status === 'approved' && !legal) setStatus(db, id, 'draft');
		return getCharacter(db, user, id);
	});
}

/** Bring an older version back, as a new version, under the same rules as any other save. */
export function restoreVersion(db: Db, user: SessionUser, id: string, version: number): Character {
	const c = editable(db, user, id);
	return saveCharacter(db, user, id, c.version, versionDoc(db, id, version));
}

function settleAt(db: Db, id: string, version: number): void {
	db.prepare('UPDATE characters SET settled_version = ? WHERE id = ?').run(version, id);
}

function setStatus(db: Db, id: string, status: Status): void {
	db.prepare('UPDATE characters SET status = ? WHERE id = ?').run(status, id);
}

/** Send a character to the GM. Rule errors must be fixed first; the GM settles approvals. */
export function submitCharacter(db: Db, user: SessionUser, id: string): void {
	transaction(db, () => {
		const c = editable(db, user, id);
		if (c.status !== 'draft') throw new CharacterError(400, 'Only a draft can be submitted.');
		const errors = evaluate(c.doc, rules).issues.filter((i) => i.severity === 'error');
		if (errors.length)
			throw new CharacterError(400, `Fix this first: ${errors.map((e) => e.message).join(' ')}`);
		setStatus(db, id, 'submitted');
	});
}

export function withdrawCharacter(db: Db, user: SessionUser, id: string): void {
	transaction(db, () => {
		const c = editable(db, user, id);
		if (c.status !== 'submitted') throw new CharacterError(400, 'This character is not submitted.');
		setStatus(db, id, 'draft');
	});
}

/** The GM agrees to one thing the rules leave to the GM. */
export function approveItem(
	db: Db,
	user: SessionUser,
	id: string,
	ref: string,
	reason: string
): void {
	gmOnly(user);
	transaction(db, () => {
		const c = getCharacter(db, user, id);
		if (!evaluate(c.doc, rules).issues.some((i) => i.severity === 'approval' && i.ref === ref))
			throw new CharacterError(400, 'Nothing here needs that approval.');
		const approvals = [
			...c.doc.approvals.filter((a) => a.ref !== ref),
			{ ref, reason: reason.trim().slice(0, 300) || 'The GM agrees.' }
		];
		insertVersion(db, user, id, c.version + 1, { ...c.doc, approvals });
	});
}

/**
 * The GM installs the implants the player asks for, or refuses. An approved character they would
 * make illegal is a draft again, as with any change of the GM's.
 */
export function answerImplants(db: Db, user: SessionUser, id: string, agree: boolean): void {
	gmOnly(user);
	transaction(db, () => {
		const c = getCharacter(db, user, id);
		const { implantsAsked, ...rest } = c.doc;
		if (!implantsAsked) throw new CharacterError(400, 'No implants are asked for.');
		const doc = agree ? { ...rest, augmentations: implantsAsked } : rest;
		insertVersion(db, user, id, c.version + 1, doc);
		if (c.status === 'approved' && !evaluate(doc, rules).ok) setStatus(db, id, 'draft');
	});
}

/** Approve a legal character. While it is approved its player changes only gear and notes. */
export function approveCharacter(db: Db, user: SessionUser, id: string): void {
	gmOnly(user);
	transaction(db, () => {
		const c = getCharacter(db, user, id);
		if (c.status === 'approved') return;
		if (!evaluate(c.doc, rules).ok)
			throw new CharacterError(400, 'It still breaks a rule or waits on an approval.');
		setStatus(db, id, 'approved');
	});
}

/** Hand an approved character back to its player, with what was open before approval open again. */
export function reopenCharacter(db: Db, user: SessionUser, id: string): void {
	gmOnly(user);
	transaction(db, () => {
		const c = getCharacter(db, user, id);
		if (c.status !== 'approved') throw new CharacterError(400, 'This character is not approved.');
		setStatus(db, id, 'draft');
	});
}

/** One more Advance: the player chooses it, and an approved character's earlier ones stay set. */
export function grantAdvance(db: Db, user: SessionUser, id: string): void {
	gmOnly(user);
	transaction(db, () => {
		const c = getCharacter(db, user, id);
		if (c.doc.build.mode !== 'ledger')
			throw new CharacterError(400, 'Only a character built from Advances can be granted one.');
		const taken = c.doc.build.advances.length;
		const approved = c.status === 'approved';
		const doc = parseDoc({
			...c.doc,
			...(approved ? { setAdvances: taken } : {}),
			targetAdvances: (c.doc.targetAdvances ?? taken) + 1
		});
		insertVersion(db, user, id, c.version + 1, doc);
		if (approved) settleAt(db, id, c.version + 1);
		setStatus(db, id, 'draft');
	});
}

export function assignOwner(db: Db, user: SessionUser, id: string, ownerId: string): void {
	gmOnly(user);
	const c = getCharacter(db, user, id);
	requireOwner(db, ownerId, c.doc.kind);
	if (ownerId === c.ownerId) return;
	// Whether to share it is the new player's to choose.
	db.prepare("UPDATE characters SET owner_id = ?, visibility = 'owner' WHERE id = ?").run(
		ownerId,
		id
	);
}

/** Show a character to every player, or stop: for its owner and the GM, whichever of them began it. */
export function setVisibility(db: Db, user: SessionUser, id: string, v: 'owner' | 'party'): void {
	editable(db, user, id);
	db.prepare('UPDATE characters SET visibility = ? WHERE id = ?').run(v, id);
}

/** A copy of a character, as a draft of the GM's own. */
export function cloneCharacter(db: Db, user: SessionUser, id: string): string {
	gmOnly(user);
	const c = getCharacter(db, user, id);
	const doc = { ...c.doc, name: `${c.doc.name.slice(0, 110)} (copy)` };
	return createCharacter(db, user, doc, c.veteran ? { veteran: c.veteran } : {});
}

/** Take a character off the roster. Its versions stay, and the GM can bring it back. */
export function removeCharacter(db: Db, user: SessionUser, id: string): void {
	const c = editable(db, user, id);
	if (!isGm(user) && c.status === 'approved')
		throw new CharacterError(403, 'Only the GM can remove an approved character.');
	db.prepare('UPDATE characters SET deleted_at = ? WHERE id = ?').run(Date.now(), id);
}

export function listRemoved(db: Db, user: SessionUser): { id: string; name: string; at: number }[] {
	gmOnly(user);
	const rows = db
		.prepare(
			'SELECT id, name, deleted_at FROM characters WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC'
		)
		.all() as unknown as { id: string; name: string; deleted_at: number }[];
	return rows.map((r) => ({ id: r.id, name: r.name, at: r.deleted_at }));
}

export function unremoveCharacter(db: Db, user: SessionUser, id: string): void {
	gmOnly(user);
	db.prepare('UPDATE characters SET deleted_at = NULL WHERE id = ?').run(id);
}
