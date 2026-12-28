import { randomUUID } from 'node:crypto';
import {
	compareVehicles,
	evaluateVehicle,
	vehicleToughness,
	VehicleDoc,
	vehicleMarkdown,
	vehicleProfile,
	vehicleText,
	vehicleWorksheet,
	type VehicleEvaluation
} from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { CharacterError, gmOnly, isGm, type VersionInfo } from './characters.ts';
import { transaction, type Db } from './db.ts';
import { PolicyError, type Status } from './policy.ts';
import { rules, RULESET_ID } from './ruleset.ts';
import { playerVehicleEdit, sameAreas, settleAsked } from './vehicle-policy.ts';

/**
 * Vehicle designs, kept as characters are: a document in versions, an owner, and a status the GM
 * settles. What anyone is sent is made here. Its owner and the GM may have the document
 * (`editableVehicle`); others get only what `seenVehicle` and `listVehicles` pick, field by field.
 */
interface Row {
	id: string;
	owner_id: string;
	owner_name: string;
	owner_role: SessionUser['role'];
	visibility: 'owner' | 'party';
	status: Status;
	updated_at: number;
	version: number;
	document: string;
}

export interface Vehicle {
	id: string;
	ownerId: string;
	ownerName: string;
	/** The GM's own design needs nobody's approval. */
	gmOwned: boolean;
	visibility: 'owner' | 'party';
	status: Status;
	updatedAt: number;
	version: number;
	doc: VehicleDoc;
}

/** The GM's notes are not among the columns: `gmNotes` alone reads them. */
const SELECT = `SELECT v.id, v.owner_id, u.display_name AS owner_name, u.role AS owner_role, v.visibility,
	v.status, v.updated_at, d.version, d.document
	FROM vehicles v JOIN users u ON u.id = v.owner_id
	JOIN vehicle_versions d ON d.vehicle_id = v.id
		AND d.version = (SELECT MAX(version) FROM vehicle_versions WHERE vehicle_id = v.id)
	WHERE v.deleted_at IS NULL`;

const toVehicle = (r: Row): Vehicle => ({
	id: r.id,
	ownerId: r.owner_id,
	ownerName: r.owner_name,
	gmOwned: r.owner_role === 'gm',
	visibility: r.visibility,
	status: r.status,
	updatedAt: r.updated_at,
	version: r.version,
	doc: VehicleDoc.parse(JSON.parse(r.document))
});

const judge = (v: Vehicle, doc = v.doc): VehicleEvaluation =>
	evaluateVehicle(doc, rules, { gmOwned: v.gmOwned });

const mayEdit = (user: SessionUser, v: Vehicle) => isGm(user) || v.ownerId === user.id;

// ---- reading ----------------------------------------------------------------

/** The whole design, for use in this file. One the user may not see is reported as missing. */
function visible(db: Db, user: SessionUser, id: string): Vehicle {
	const row = db.prepare(`${SELECT} AND v.id = ?`).get(id) as unknown as Row | undefined;
	const v = row && toVehicle(row);
	if (!v || !(mayEdit(user, v) || v.visibility === 'party'))
		throw new CharacterError(404, 'No such vehicle.');
	return v;
}

/** A design the user may change: the owner's own, or any for the GM. */
export function editableVehicle(db: Db, user: SessionUser, id: string): Vehicle {
	const v = visible(db, user, id);
	if (!mayEdit(user, v))
		throw new CharacterError(403, 'Only the owner and the GM can change this vehicle.');
	return v;
}

/** A line of the list. What is wrong with a design, or asked for, is for its owner and the GM. */
function summarize(user: SessionUser, v: Vehicle) {
	const ev = judge(v);
	const count = (s: string) => ev.issues.filter((i) => i.severity === s).length;
	return {
		id: v.id,
		name: v.doc.name,
		ownerId: v.ownerId,
		ownerName: v.ownerName,
		gmOwned: v.gmOwned,
		visibility: v.visibility,
		status: v.status,
		updatedAt: v.updatedAt,
		size: v.doc.size,
		moves: v.doc.locomotion.map((id) => rules.name('locomotion', id)).join(', '),
		mph: ev.derived.mph,
		toughness: vehicleToughness(ev.derived),
		...(mayEdit(user, v)
			? {
					errors: count('error'),
					approvals: count('approval'),
					asks: v.doc.advancedAsked !== undefined
				}
			: {})
	};
}

/** The GM sees every design; a player their own, and any that is shared. */
export function listVehicles(db: Db, user: SessionUser) {
	const rows = isGm(user)
		? db.prepare(`${SELECT} ORDER BY v.name COLLATE NOCASE`).all()
		: db
				.prepare(
					`${SELECT} AND (v.owner_id = ? OR v.visibility = 'party') ORDER BY v.name COLLATE NOCASE`
				)
				.all(user.id);
	return (rows as unknown as Row[]).map((r) => summarize(user, toVehicle(r)));
}

/** A design as this user sees it: for the party, the profile and the slot table and no more. */
export function seenVehicle(db: Db, user: SessionUser, id: string) {
	const v = visible(db, user, id);
	const ev = judge(v);
	const profile = vehicleProfile(v.doc, ev, rules);
	const edit = mayEdit(user, v);
	return {
		id: v.id,
		name: v.doc.name,
		ownerId: v.ownerId,
		ownerName: v.ownerName,
		gmOwned: v.gmOwned,
		visibility: v.visibility,
		status: v.status,
		canEdit: edit,
		profile,
		markdown: vehicleMarkdown(profile),
		text: vehicleText(profile),
		...(edit
			? {
					dimensions: v.doc.dimensions,
					concept: v.doc.concept,
					appearance: v.doc.appearance,
					notes: v.doc.notes,
					worksheet: vehicleWorksheet(v.doc, ev),
					issues: ev.issues,
					asked: askedOf(v, ev),
					loadOptions: v.doc.loadOptions.map((x) => rules.name('vehicle-load', x)),
					versions: versionsOf(db, v.id)
				}
			: {}),
		...(isGm(user) ? { gmNotes: gmNotes(db, user, id) } : {})
	};
}
export type SeenVehicle = ReturnType<typeof seenVehicle>;

/**
 * The printed sheet. It is handed round the table, so nothing on it says what the GM alone knows
 * or is still to decide; the designer's own words are for those who may edit, as on the page.
 */
export function vehicleSheet(db: Db, user: SessionUser, id: string) {
	const v = visible(db, user, id);
	const ev = judge(v);
	const { dimensions, concept, appearance, notes } = v.doc;
	return {
		id: v.id,
		ownerName: v.ownerName,
		status: v.status,
		profile: vehicleProfile(v.doc, ev, rules),
		wounds: ev.derived.wounds,
		...(mayEdit(user, v)
			? {
					loadOptions: v.doc.loadOptions.map((x) => rules.name('vehicle-load', x)),
					words: { dimensions, concept, appearance, notes },
					worksheet: vehicleWorksheet(v.doc, ev)
				}
			: {})
	};
}

/** Two designs the user may see, side by side. */
export function compareSeen(db: Db, user: SessionUser, a: string, b: string) {
	const both = [visible(db, user, a), visible(db, user, b)] as const;
	const [x, y] = both.map((v) => ({ doc: v.doc, ev: judge(v) }));
	return {
		sides: both.map((v) => ({
			id: v.id,
			name: v.doc.name,
			ownerName: v.ownerName,
			status: v.status
		})),
		...compareVehicles(x!, y!, rules, { worksheet: both.every((v) => mayEdit(user, v)) })
	};
}

/** The areas asked for, beside those there are, and the slots the design would then use. */
function askedOf(v: Vehicle, ev: VehicleEvaluation) {
	const { advanced, advancedAsked } = v.doc;
	if (!advancedAsked) return undefined;
	return {
		add: advancedAsked.filter((a) => !advanced.includes(a)),
		remove: advanced.filter((a) => !advancedAsked.includes(a)),
		used: ev.slots.used,
		then: ev.slots.ifGranted ?? ev.slots.used,
		total: ev.slots.total
	};
}

/** What the GM alone knows of a design. Its owner is never told that there is anything. */
export function gmNotes(db: Db, user: SessionUser, id: string): string {
	gmOnly(user);
	const r = db.prepare('SELECT gm_notes FROM vehicles WHERE id = ?').get(id);
	return (r as { gm_notes: string } | undefined)?.gm_notes ?? '';
}

export function saveGmNotes(db: Db, user: SessionUser, id: string, text: string): void {
	gmOnly(user);
	visible(db, user, id);
	const notes = text.replace(/\r\n?/g, '\n').trim();
	if (notes.length > 10000) throw new CharacterError(400, 'Notes may be 10,000 letters at most.');
	db.prepare('UPDATE vehicles SET gm_notes = ? WHERE id = ?').run(notes, id);
}

function versionsOf(db: Db, id: string): VersionInfo[] {
	const rows = db
		.prepare(
			`SELECT d.version, d.created_at, u.display_name FROM vehicle_versions d
			 JOIN users u ON u.id = d.created_by WHERE d.vehicle_id = ? ORDER BY d.version DESC`
		)
		.all(id) as unknown as { version: number; created_at: number; display_name: string }[];
	return rows.map((r) => ({ version: r.version, createdAt: r.created_at, by: r.display_name }));
}

// ---- making -----------------------------------------------------------------

function parseDoc(input: unknown): VehicleDoc {
	const parsed = VehicleDoc.safeParse(input);
	if (!parsed.success) {
		const i = parsed.error.issues[0];
		throw new CharacterError(
			400,
			`The vehicle could not be read${i ? `: ${i.path.join('.')} ${i.message}` : ''}.`
		);
	}
	if (parsed.data.ruleset !== RULESET_ID)
		throw new CharacterError(400, `Unknown ruleset "${parsed.data.ruleset}".`);
	return parsed.data;
}

function insertVersion(db: Db, user: SessionUser, id: string, version: number, doc: VehicleDoc) {
	const now = Date.now();
	db.prepare(
		'INSERT INTO vehicle_versions (vehicle_id, version, document, created_by, created_at) VALUES (?, ?, ?, ?, ?)'
	).run(id, version, JSON.stringify(doc), user.id, now);
	db.prepare('UPDATE vehicles SET name = ?, updated_at = ? WHERE id = ?').run(doc.name, now, id);
}

/** Put a document the server made on the list, as a draft of the user's own. */
function create(db: Db, user: SessionUser, doc: VehicleDoc): string {
	const id = randomUUID();
	const now = Date.now();
	transaction(db, () => {
		db.prepare(
			`INSERT INTO vehicles (id, owner_id, name, ruleset_id, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?)`
		).run(id, user.id, doc.name, doc.ruleset, now, now);
		insertVersion(db, user, id, 1, doc);
	});
	return id;
}

/** A bare frame, to design from. */
export function newVehicle(
	db: Db,
	user: SessionUser,
	from: { name: string; size: number; locomotion: string }
): string {
	if (!rules.get('locomotion', from.locomotion))
		throw new CharacterError(400, 'Choose how it moves.');
	const { name, size, locomotion } = from;
	return create(
		db,
		user,
		parseDoc({ schema: 1, ruleset: RULESET_ID, name, size, locomotion: [locomotion] })
	);
}

/** The design itself: what a copy has whoever makes it. */
const DESIGN = [
	'schema',
	'ruleset',
	'size',
	'locomotion',
	'mods',
	'weapons',
	'equipment',
	'loadSlots',
	'loadOptions',
	'loads',
	'crew',
	'maker',
	'mv'
] as const;
/** What a copy has too if whoever makes it may read the original's document. */
const WORDS = ['dimensions', 'weights', 'power', 'concept', 'appearance', 'notes'] as const;

/**
 * A copy of a design the user can see, as a draft of their own. What the GM gave stays behind: a
 * player's copy asks for the advanced areas again, and only the GM's keeps them.
 */
export function copyVehicle(db: Db, user: SessionUser, id: string, name = ''): string {
	const v = visible(db, user, id);
	const own = mayEdit(user, v);
	const fields = own ? [...DESIGN, ...WORDS] : DESIGN;
	const wanted = (own && v.doc.advancedAsked) || v.doc.advanced;
	const picked = Object.fromEntries(fields.map((f) => [f, v.doc[f]]));
	const areas = isGm(user)
		? { advanced: v.doc.advanced }
		: wanted.length
			? { advancedAsked: wanted }
			: {};
	return create(
		db,
		user,
		parseDoc({ ...picked, ...areas, name: name.trim() || `${v.doc.name.slice(0, 110)} (copy)` })
	);
}

// ---- changing ---------------------------------------------------------------

function setStatus(db: Db, id: string, status: Status): void {
	db.prepare('UPDATE vehicles SET status = ? WHERE id = ?').run(status, id);
}

/**
 * Save a new version over `base`. Any design that reads may be saved, legal or not; submitting is
 * what requires a legal one.
 */
export function saveVehicle(
	db: Db,
	user: SessionUser,
	id: string,
	base: number,
	input: unknown
): { version: number; status: Status } {
	const next = parseDoc(input);
	return transaction(db, () => {
		const v = editableVehicle(db, user, id);
		if (v.version !== base)
			throw new CharacterError(
				409,
				'This vehicle was changed elsewhere since you opened it. Reload to see the newer version.'
			);
		let doc = settleAsked(next);
		if (!isGm(user)) {
			try {
				doc = playerVehicleEdit(v.doc, next, v.status);
			} catch (err) {
				if (err instanceof PolicyError) throw new CharacterError(403, err.message);
				throw err;
			}
		} else if (!sameAreas(next, v.doc)) {
			// The GM has settled the areas, so nothing is being asked for any more.
			doc = { ...next };
			delete doc.advancedAsked;
		}
		const wrong = judge(v, doc).issues.find((i) => ['error', 'approval'].includes(i.severity));
		if (v.status === 'approved' && !isGm(user) && wrong)
			throw new CharacterError(403, `An approved design must stay legal. ${wrong.message}`);
		insertVersion(db, user, id, base + 1, doc);
		// A player's change takes a submitted design back; the GM's own leaves it where it is.
		const status =
			(v.status === 'submitted' && !isGm(user)) || (v.status === 'approved' && wrong)
				? 'draft'
				: v.status;
		setStatus(db, id, status);
		return { version: base + 1, status };
	});
}

/** Bring an older version back, as a new version, under the same rules as any other save. */
export function restoreVehicle(db: Db, user: SessionUser, id: string, version: number): void {
	const v = editableVehicle(db, user, id);
	const row = db
		.prepare('SELECT document FROM vehicle_versions WHERE vehicle_id = ? AND version = ?')
		.get(id, version) as { document: string } | undefined;
	if (!row) throw new CharacterError(404, 'No such version.');
	saveVehicle(db, user, id, v.version, JSON.parse(row.document));
}

const UNANSWERED = 'The GM has yet to answer the request for advanced areas.';

/** Send a design to the GM. Rule errors must be fixed, and advanced areas answered, first. */
export function submitVehicle(db: Db, user: SessionUser, id: string): void {
	transaction(db, () => {
		const v = editableVehicle(db, user, id);
		if (v.status !== 'draft') throw new CharacterError(400, 'Only a draft can be submitted.');
		if (v.doc.advancedAsked) throw new CharacterError(400, UNANSWERED);
		const errors = judge(v).issues.filter((i) => i.severity === 'error');
		if (errors.length)
			throw new CharacterError(400, `Fix this first: ${errors.map((e) => e.message).join(' ')}`);
		setStatus(db, id, 'submitted');
	});
}

export function withdrawVehicle(db: Db, user: SessionUser, id: string): void {
	transaction(db, () => {
		const v = editableVehicle(db, user, id);
		if (v.status !== 'submitted') throw new CharacterError(400, 'This design is not submitted.');
		setStatus(db, id, 'draft');
	});
}

/** The GM agrees to one thing the rules leave to the GM. */
export function allowInVehicle(
	db: Db,
	user: SessionUser,
	id: string,
	ref: string,
	reason: string
): void {
	gmOnly(user);
	transaction(db, () => {
		const v = visible(db, user, id);
		if (!judge(v).issues.some((i) => i.severity === 'approval' && i.ref === ref))
			throw new CharacterError(400, 'Nothing here needs that approval.');
		const approvals = [
			...v.doc.approvals.filter((a) => a.ref !== ref),
			{ ref, reason: reason.trim().slice(0, 300) || 'The GM agrees.' }
		];
		insertVersion(db, user, id, v.version + 1, { ...v.doc, approvals });
	});
}

/** The GM grants the advanced areas asked for, or refuses. */
export function answerAreas(db: Db, user: SessionUser, id: string, agree: boolean): void {
	gmOnly(user);
	transaction(db, () => {
		const v = visible(db, user, id);
		const { advancedAsked, ...rest } = v.doc;
		if (!advancedAsked) throw new CharacterError(400, 'No advanced areas are asked for.');
		const doc = agree ? { ...rest, advanced: advancedAsked } : rest;
		insertVersion(db, user, id, v.version + 1, doc);
		if (v.status === 'approved' && !judge(v, doc).ok) setStatus(db, id, 'draft');
	});
}

/** Approve a legal design. While it is approved its owner changes its loads and words only. */
export function approveVehicle(db: Db, user: SessionUser, id: string): void {
	gmOnly(user);
	transaction(db, () => {
		const v = visible(db, user, id);
		if (v.status === 'approved') return;
		if (v.doc.advancedAsked) throw new CharacterError(400, UNANSWERED);
		if (!judge(v).ok)
			throw new CharacterError(400, 'It still breaks a rule or waits on an approval.');
		setStatus(db, id, 'approved');
	});
}

export function reopenVehicle(db: Db, user: SessionUser, id: string): void {
	gmOnly(user);
	transaction(db, () => {
		if (visible(db, user, id).status !== 'approved')
			throw new CharacterError(400, 'This design is not approved.');
		setStatus(db, id, 'draft');
	});
}

/**
 * Give a design to someone else, unshared. The GM's own needed no approvals; in a player's hands
 * it does, so what it has is approved as it passes over.
 */
export function assignVehicle(db: Db, user: SessionUser, id: string, ownerId: string): void {
	gmOnly(user);
	transaction(db, () => {
		const v = visible(db, user, id);
		const to = db
			.prepare('SELECT role FROM users WHERE id = ? AND removed_at IS NULL')
			.get(ownerId) as { role: SessionUser['role'] } | undefined;
		if (!to) throw new CharacterError(400, 'No such account.');
		if (ownerId === v.ownerId) return;
		if (v.gmOwned && to.role !== 'gm') {
			const given = evaluateVehicle(v.doc, rules).issues.flatMap((i) =>
				i.severity === 'approval' && i.ref ? [{ ref: i.ref, reason: 'The GM designed it so.' }] : []
			);
			if (given.length) {
				const approvals = [...v.doc.approvals, ...given];
				insertVersion(db, user, id, v.version + 1, { ...v.doc, approvals });
			}
		}
		db.prepare("UPDATE vehicles SET owner_id = ?, visibility = 'owner' WHERE id = ?").run(
			ownerId,
			id
		);
	});
}

/** Share a design with every player, or stop: for its owner and the GM. */
export function shareVehicle(db: Db, user: SessionUser, id: string, v: 'owner' | 'party'): void {
	editableVehicle(db, user, id);
	db.prepare('UPDATE vehicles SET visibility = ? WHERE id = ?').run(v, id);
}

/** Take a design off the list. Its versions stay, and the GM can bring it back. */
export function removeVehicle(db: Db, user: SessionUser, id: string): void {
	const v = editableVehicle(db, user, id);
	if (!isGm(user) && v.status === 'approved')
		throw new CharacterError(403, 'Only the GM can remove an approved design.');
	db.prepare('UPDATE vehicles SET deleted_at = ? WHERE id = ?').run(Date.now(), id);
}

export function listRemovedVehicles(
	db: Db,
	user: SessionUser
): { id: string; name: string; at: number }[] {
	gmOnly(user);
	return db
		.prepare(
			'SELECT id, name, deleted_at AS at FROM vehicles WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC'
		)
		.all()
		.map((r) => ({ ...r })) as unknown as { id: string; name: string; at: number }[];
}

export function unremoveVehicle(db: Db, user: SessionUser, id: string): void {
	gmOnly(user);
	db.prepare('UPDATE vehicles SET deleted_at = NULL WHERE id = ?').run(id);
}
