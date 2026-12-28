import type { VehicleDoc } from '@sw-char/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import { blankCharacter, CharacterError, createCharacter, getCharacter } from './characters.ts';
import { migrate, openDb, schemaVersion, type Db } from './db.ts';
import {
	allowInVehicle,
	answerAreas,
	approveVehicle,
	assignVehicle,
	compareSeen,
	copyVehicle,
	editableVehicle,
	gmNotes,
	listRemovedVehicles,
	listVehicles,
	newVehicle,
	removeVehicle,
	reopenVehicle,
	restoreVehicle,
	saveGmNotes,
	saveVehicle,
	seenVehicle,
	shareVehicle,
	submitVehicle,
	unremoveVehicle,
	vehicleSheet,
	withdrawVehicle
} from './vehicles.ts';

let db: Db;
const user = (id: string, role: 'gm' | 'player'): SessionUser => ({
	id,
	username: id,
	displayName: id,
	role
});
const gm = user('gm', 'gm');
const will = user('will', 'player');
const mike = user('mike', 'player');
const withUsers = (d: Db) => {
	const add = d.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will, mike]) add.run(u.id, u.username, u.displayName, u.role);
	return d;
};
beforeEach(() => {
	db = withUsers(openDb(':memory:'));
});

const status = (work: () => unknown): number | undefined => {
	try {
		work();
	} catch (err) {
		if (err instanceof CharacterError) return err.status;
		throw err;
	}
	return undefined;
};
const frame = (u: SessionUser, size = 7) =>
	newVehicle(db, u, { name: 'Carrier', size, locomotion: 'wheeled' });
const docOf = (id: string) => editableVehicle(db, gm, id).doc;
/** Save the stored design with some fields changed. */
const save = (u: SessionUser, id: string, over: Partial<VehicleDoc>) => {
	const v = editableVehicle(db, gm, id);
	return saveVehicle(db, u, id, v.version, { ...v.doc, ...over });
};
const mods = (m: Record<string, number>) => Object.entries(m).map(([id, count]) => ({ id, count }));
const CARRIER: Partial<VehicleDoc> = {
	mods: mods({
		toughness: 5,
		armor: 5,
		'increased-speed': 1,
		'four-wheel-drive': 1,
		'passenger-pod': 1,
		'av-system': 1,
		stabilizer: 1
	}),
	weapons: [
		{ id: 'cp-50-caliber', linked: 1, mount: 'remote', reloads: 0 },
		{ id: 'cp-grenade-launcher', linked: 1, mount: 'remote', reloads: 0 }
	],
	equipment: [{ name: 'Two drones', slots: 1 }],
	loadSlots: 2,
	loadOptions: ['cargo', 'load-stinger'],
	crew: { operators: 2, passengers: 9 }
};
const allowAll = (id: string) => {
	for (const i of seenVehicle(db, gm, id).issues ?? [])
		if (i.severity === 'approval') allowInVehicle(db, gm, id, i.ref!, '');
};
/** Will's carrier, approved by the GM. */
const approved = () => {
	const id = frame(will);
	save(will, id, { ...CARRIER, advancedAsked: ['armor'] });
	answerAreas(db, gm, id, true);
	allowAll(id);
	submitVehicle(db, will, id);
	approveVehicle(db, gm, id);
	return id;
};

describe('a design, from bare frame to approval', () => {
	it('is designed, granted its area, submitted, approved, and then loaded', () => {
		const id = frame(will);
		save(will, id, { ...CARRIER, advancedAsked: ['armor'] });
		expect(seenVehicle(db, will, id)).toMatchObject({
			status: 'draft',
			asked: { add: ['armor'], remove: [], used: 24, then: 21, total: 21 }
		});
		// The request shows on the GM's list while the design is a draft.
		expect(listVehicles(db, gm)[0]).toMatchObject({ id, status: 'draft', asks: true, errors: 1 });
		expect(status(() => submitVehicle(db, will, id))).toBe(400);
		answerAreas(db, gm, id, true);
		expect(docOf(id)).toMatchObject({ advanced: ['armor'] });
		expect(docOf(id).advancedAsked).toBeUndefined();

		submitVehicle(db, will, id);
		expect(status(() => approveVehicle(db, gm, id))).toBe(400);
		allowAll(id);
		approveVehicle(db, gm, id);
		expect(listVehicles(db, will)[0]).toMatchObject({
			status: 'approved',
			errors: 0,
			approvals: 0,
			asks: false,
			toughness: '25 (10)'
		});
		expect(save(will, id, { loads: ['load-stinger', 'cargo'] }).status).toBe('approved');
		expect(seenVehicle(db, will, id).profile.loads).toEqual(['Eight Stingers', 'Cargo']);
	});

	it('cannot be sent, or approved, while a request waits, even if it fits without', () => {
		const id = frame(will);
		save(will, id, { advancedAsked: ['stealth'] });
		expect(status(() => submitVehicle(db, will, id))).toBe(400);
		expect(status(() => approveVehicle(db, gm, id))).toBe(400);
		answerAreas(db, gm, id, false);
		expect(docOf(id).advanced).toEqual([]);
		submitVehicle(db, will, id);
		expect(status(() => answerAreas(db, gm, id, true))).toBe(400);
	});

	it('is a draft again when its player changes or withdraws it', () => {
		const id = frame(will);
		submitVehicle(db, will, id);
		withdrawVehicle(db, will, id);
		submitVehicle(db, will, id);
		expect(save(gm, id, { mv: 3 }).status).toBe('submitted');
		expect(save(will, id, { mv: 4 }).status).toBe('draft');
	});

	it('is a draft again when the GM makes an approved one illegal', () => {
		const id = approved();
		expect(save(gm, id, { mv: 9 }).status).toBe('approved');
		expect(save(gm, id, { advanced: [] }).status).toBe('draft');
	});

	it('refuses a save over a newer version, and one that cannot be read', () => {
		const id = frame(will);
		save(will, id, { mv: 1 });
		expect(status(() => saveVehicle(db, will, id, 1, docOf(id)))).toBe(409);
		expect(status(() => save(will, id, { size: 99 }))).toBe(400);
		expect(status(() => save(will, id, { ruleset: 'other' }))).toBe(400);
	});
});

describe("what is the GM's to give", () => {
	it("keeps areas, approvals and overrides out of a player's save", () => {
		const id = frame(will);
		save(will, id, {
			mv: 5,
			advanced: ['armor'],
			approvals: [{ ref: 'equipment:Crane:1', reason: 'Mine' }],
			overrides: [{ stat: 'toughness', value: 99, reason: 'Mine' }]
		});
		expect(docOf(id)).toMatchObject({ mv: 5, advanced: [], approvals: [], overrides: [] });
	});

	it("keeps the GM's figures when the player saves", () => {
		const id = frame(will);
		const overrides = [{ stat: 'toughness' as const, value: 13, reason: 'House figure' }];
		save(gm, id, { overrides });
		save(will, id, { overrides: [], mv: 2 });
		expect(docOf(id)).toMatchObject({ overrides, mv: 2 });
	});

	it('takes asking for what there is as no request, in any order', () => {
		const id = frame(will);
		save(gm, id, { advanced: ['ai', 'armor'] });
		save(will, id, { advancedAsked: ['armor', 'ai'] });
		expect(docOf(id).advancedAsked).toBeUndefined();
		save(will, id, { advancedAsked: [] });
		expect(seenVehicle(db, will, id).asked).toMatchObject({ add: [], remove: ['ai', 'armor'] });
	});

	it("drops the request when the GM sets the areas, and not at the GM's other changes", () => {
		const id = frame(will);
		save(will, id, { advancedAsked: ['ai'] });
		save(gm, id, { mv: 3 });
		expect(docOf(id).advancedAsked).toEqual(['ai']);
		save(gm, id, { advanced: ['armor'] });
		expect(docOf(id).advancedAsked).toBeUndefined();
	});

	it.each<[string, Partial<VehicleDoc>]>([
		['a Mod', { mods: mods({ toughness: 1 }) }],
		['a weapon', { weapons: [] }],
		['the loads it can take', { loadOptions: ['load-hellfire'] }],
		['its load slots', { loadSlots: 3 }],
		['its name', { name: 'Other' }],
		['its MV', { mv: 1 }],
		['its crew', { crew: { operators: 1, passengers: 1 } }],
		['a load it cannot take', { loads: ['load-hellfire'] }],
		['a load too many', { loads: ['cargo', 'cargo', 'cargo'] }]
	])("refuses a player's change to %s once approved", (_, over) => {
		const id = approved();
		const before = docOf(id);
		expect(status(() => save(will, id, over))).toBe(403);
		expect(docOf(id)).toEqual(before);
	});

	it('lets a player change words, and ask for areas, once approved', () => {
		const id = approved();
		const words = { appearance: 'Green.', notes: 'Oiled.' };
		save(will, id, { ...words, advancedAsked: ['armor', 'ai'] });
		expect(docOf(id)).toMatchObject({ ...words, advancedAsked: ['armor', 'ai'] });
		expect(editableVehicle(db, will, id).status).toBe('approved');
		answerAreas(db, gm, id, true);
		expect(editableVehicle(db, will, id)).toMatchObject({
			status: 'approved',
			doc: { advanced: ['armor', 'ai'] }
		});
	});

	it('brings an old version back only as a save would', () => {
		const id = approved();
		expect(status(() => restoreVehicle(db, will, id, 1))).toBe(403);
		reopenVehicle(db, gm, id);
		restoreVehicle(db, will, id, 1);
		// The bare frame again, with what the GM gave since.
		expect(docOf(id)).toMatchObject({ mods: [], advanced: ['armor'] });
		expect(docOf(id).approvals.length).toBeGreaterThan(0);
		expect(status(() => restoreVehicle(db, will, id, 99))).toBe(404);
	});

	it("approves nothing on a player's word", () => {
		const id = frame(will);
		save(will, id, { ...CARRIER, advancedAsked: ['armor'] });
		const ref = 'equipment:Two drones:1';
		for (const work of [
			() => allowInVehicle(db, will, id, ref, ''),
			() => answerAreas(db, will, id, true),
			() => approveVehicle(db, will, id),
			() => reopenVehicle(db, will, id),
			() => assignVehicle(db, will, id, mike.id),
			() => saveGmNotes(db, will, id, 'x'),
			() => gmNotes(db, will, id),
			() => listRemovedVehicles(db, will),
			() => unremoveVehicle(db, will, id)
		])
			expect(status(work)).toBe(403);
		expect(status(() => allowInVehicle(db, gm, id, 'equipment:Other:1', ''))).toBe(400);
	});

	it("asks no approval of the GM's own design, and approves what it has when given away", () => {
		const id = frame(gm);
		save(gm, id, { ...CARRIER, advanced: ['armor'] });
		approveVehicle(db, gm, id);
		shareVehicle(db, gm, id, 'party');
		assignVehicle(db, gm, id, will.id);
		expect(listVehicles(db, will)[0]).toMatchObject({
			ownerId: 'will',
			visibility: 'owner',
			status: 'approved',
			errors: 0,
			approvals: 0
		});
		expect(save(will, id, { loads: ['cargo'] }).status).toBe('approved');
		expect(status(() => assignVehicle(db, gm, id, 'nobody'))).toBe(400);
	});
});

describe('who sees what', () => {
	const SECRET = 'marker-gm-notes';
	const NOTES = 'marker-notes';
	const everything = (u: SessionUser, id: string) => {
		const got: unknown[] = [listVehicles(db, u)];
		for (const work of [
			() => seenVehicle(db, u, id),
			() => editableVehicle(db, u, id),
			() => save(u, id, { mv: 6 }),
			() => editableVehicle(db, u, copyVehicle(db, u, id)),
			() => seenVehicle(db, u, copyVehicle(db, u, id)),
			() => restoreVehicle(db, u, id, 1),
			() => editableVehicle(db, u, id)
		])
			try {
				got.push(work());
			} catch (err) {
				if (!(err instanceof CharacterError)) throw err;
				got.push(err.message);
			}
		return JSON.stringify(got);
	};
	const marked = () => {
		const id = frame(will);
		save(will, id, {
			notes: NOTES,
			concept: 'marker-concept',
			appearance: 'marker-appearance',
			dimensions: 'marker-dimensions',
			weights: [{ item: 'marker-weight', lb: 5 }],
			advancedAsked: ['ai']
		});
		save(gm, id, {
			advanced: ['armor'],
			mods: mods({ armor: 2, 'passenger-pod': 1 }),
			overrides: [{ stat: 'wounds', value: 6, reason: 'marker-reason' }]
		});
		save(will, id, { advancedAsked: ['armor', 'stealth'] });
		saveGmNotes(db, gm, id, SECRET);
		return id;
	};

	it("tells nobody but the GM of the GM's notes, the owner included", () => {
		const id = marked();
		shareVehicle(db, will, id, 'party');
		expect(seenVehicle(db, gm, id).gmNotes).toBe(SECRET);
		for (const u of [will, mike]) {
			expect(everything(u, id)).not.toContain(SECRET);
			expect(seenVehicle(db, u, id)).not.toHaveProperty('gmNotes');
		}
		// Nor does the GM's own copy take them along.
		expect(gmNotes(db, gm, copyVehicle(db, gm, id))).toBe('');
	});

	it('shows a player no design that is not theirs or shared', () => {
		const id = marked();
		expect(listVehicles(db, mike)).toEqual([]);
		for (const work of [
			() => seenVehicle(db, mike, id),
			() => vehicleSheet(db, mike, id),
			() => compareSeen(db, mike, id, id),
			() => editableVehicle(db, mike, id),
			() => copyVehicle(db, mike, id),
			() => shareVehicle(db, mike, id, 'party'),
			() => removeVehicle(db, mike, id)
		])
			expect(status(work)).toBe(404);
		expect(everything(mike, id)).not.toContain('Carrier');
		const own = frame(mike);
		expect(status(() => compareSeen(db, mike, id, own))).toBe(404);
		expect(status(() => compareSeen(db, mike, own, id))).toBe(404);
	});

	it('shows the party the profile and slot table of a shared one, and nothing else', () => {
		const id = marked();
		shareVehicle(db, will, id, 'party');
		const seen = seenVehicle(db, mike, id);
		expect(Object.keys(seen).sort()).toEqual([
			'canEdit',
			'gmOwned',
			'id',
			'markdown',
			'name',
			'ownerId',
			'ownerName',
			'profile',
			'status',
			'text',
			'visibility'
		]);
		// With the figure the GM keeps, though not the reason.
		expect(seen.profile.row).toContainEqual({ label: 'Wounds', value: '6' });
		expect(everything(mike, id)).not.toContain('marker-');
		const line = listVehicles(db, mike)[0]!;
		for (const k of ['errors', 'approvals', 'asks']) expect(line).not.toHaveProperty(k);
		for (const work of [
			() => editableVehicle(db, mike, id),
			() => save(mike, id, { mv: 1 }),
			() => submitVehicle(db, mike, id),
			() => shareVehicle(db, mike, id, 'owner'),
			() => removeVehicle(db, mike, id)
		])
			expect(status(work)).toBe(403);
		shareVehicle(db, will, id, 'owner');
		expect(status(() => seenVehicle(db, mike, id))).toBe(404);
		expect(listVehicles(db, mike).filter((v) => v.ownerId !== 'mike')).toEqual([]);
	});

	it('prints and compares no more than the page shows', () => {
		const id = marked();
		saveGmNotes(db, gm, id, 'marker-gm');
		shareVehicle(db, will, id, 'party');
		const other = frame(mike);
		const sheet = vehicleSheet(db, mike, id);
		expect(Object.keys(sheet).sort()).toEqual(['id', 'ownerName', 'profile', 'status', 'wounds']);
		expect(sheet.wounds).toBe(6);
		expect(JSON.stringify(sheet)).not.toContain('marker-');
		// Not on the GM's print either: a sheet is handed round.
		expect(JSON.stringify(vehicleSheet(db, gm, id))).not.toContain('marker-gm');
		expect(vehicleSheet(db, will, id).words?.notes).toBe(docOf(id).notes);

		save(gm, id, {
			weights: [{ item: 'marker-hull', lb: 24000 }],
			power: { by: 'day', gallons: 125, gallonsPerDay: 25, roadMiles: 150, countryMiles: 70 }
		});
		const labels = (u: SessionUser) => compareSeen(db, u, id, other).figures.map((r) => r.label);
		expect(labels(gm)).toEqual(expect.arrayContaining(['Weight', 'Fuel', 'Range on roads']));
		for (const u of [gm, will])
			for (const seen of [seenVehicle(db, u, id), vehicleSheet(db, u, id)])
				expect(seen.worksheet).toMatchObject({ total: '24,875 lb' });
		for (const seen of [seenVehicle(db, mike, id), vehicleSheet(db, mike, id)]) {
			expect(seen).not.toHaveProperty('worksheet');
			expect(JSON.stringify(seen)).not.toMatch(/24,?875|750 miles|gallon/);
		}
		expect(editableVehicle(db, mike, copyVehicle(db, mike, id)).doc).not.toHaveProperty('power');
		for (const l of ['Weight', 'Fuel', 'Range on roads']) expect(labels(mike)).not.toContain(l);
		const seen = compareSeen(db, mike, id, other);
		expect(seen.sides.map((s) => s.ownerName)).toEqual(['will', 'mike']);
		expect(JSON.stringify(seen)).not.toContain('marker-');
	});

	it("leaves behind what the GM gave when a player copies, and keeps the GM's areas", () => {
		const id = marked();
		shareVehicle(db, will, id, 'party');
		const mine = editableVehicle(db, mike, copyVehicle(db, mike, id, ' Mine '));
		expect(mine).toMatchObject({ ownerId: 'mike', visibility: 'owner', status: 'draft' });
		expect(mine.doc).toMatchObject({
			name: 'Mine',
			mods: docOf(id).mods,
			advanced: [],
			advancedAsked: ['armor'],
			approvals: [],
			overrides: [],
			weights: []
		});
		const again = editableVehicle(db, will, copyVehicle(db, will, id)).doc;
		expect(again).toMatchObject({
			name: 'Carrier (copy)',
			notes: NOTES,
			advanced: [],
			advancedAsked: ['armor', 'stealth'],
			overrides: []
		});
		const gms = editableVehicle(db, gm, copyVehicle(db, gm, id)).doc;
		expect(gms).toMatchObject({ advanced: ['armor'], overrides: [], notes: NOTES });
		expect(gms.advancedAsked).toBeUndefined();
	});

	it('takes a design off every list until the GM brings it back', () => {
		const id = approved();
		expect(status(() => removeVehicle(db, will, id))).toBe(403);
		removeVehicle(db, gm, id);
		expect(status(() => seenVehicle(db, will, id))).toBe(404);
		expect(listRemovedVehicles(db, gm)).toMatchObject([{ id, name: 'Carrier' }]);
		unremoveVehicle(db, gm, id);
		expect(listVehicles(db, will)).toHaveLength(1);
	});
});

it('is added to a database of schema 14, whose characters stay as they were', () => {
	const old = withUsers(openDb(':memory:', 14));
	const id = createCharacter(old, will, blankCharacter('Pat'));
	const before = old.prepare('SELECT * FROM character_versions').all();
	const roster = old.prepare('SELECT * FROM characters').all();
	migrate(old);
	expect(old.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: schemaVersion });
	expect(old.prepare('SELECT * FROM character_versions').all()).toEqual(before);
	expect(old.prepare('SELECT * FROM characters').all()).toEqual(roster);
	expect(getCharacter(old, will, id).doc.name).toBe('Pat');
	db = old;
	expect(status(() => newVehicle(db, will, { name: 'X', size: 5, locomotion: 'legs' }))).toBe(400);
	expect(listVehicles(db, will)).toEqual([]);
	frame(will);
	expect(listVehicles(db, will)).toHaveLength(1);
});
