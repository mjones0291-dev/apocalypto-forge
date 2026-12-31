import { OPENING, type Card, type CommunityChance, type Figures } from '@sw-char/engine';
import { describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import { CharacterError } from './characters.ts';
import {
	acceptRoll,
	amendRoll,
	beginRoll,
	changeByHand,
	draftOutcome,
	dropRoll,
	getCommunity,
	listSheets,
	removeSheet,
	saveSheetNotes,
	seenCommunity,
	shareSheet,
	startSheet,
	undoLast
} from './communities.ts';
import { readAmendment, readFigures } from './community-form.ts';
import { migrate, openDb, schemaVersion, type Db } from './db.ts';
import { createEntry, removeEntry, shareEntry, unremoveEntry } from './world.ts';

const user = (id: string, role: 'gm' | 'player'): SessionUser => ({
	id,
	username: id,
	displayName: id,
	role
});
const gm = user('gm', 'gm');
const will = user('will', 'player');

function open(upTo?: number): Db {
	const db = openDb(':memory:', upTo);
	for (const u of [gm, will])
		db.prepare(
			"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
		).run(u.id, u.username, u.displayName, u.role);
	return db;
}
const status = (work: () => unknown): number | undefined => {
	try {
		work();
	} catch (err) {
		if (err instanceof CharacterError) return err.status;
		throw err;
	}
	return undefined;
};
/** Dice and cards in the order they come. */
function luck(dice: number[], cards: Card[] = []): CommunityChance {
	return {
		die: () => {
			const n = dice.shift();
			if (n === undefined) throw new Error('No throw left.');
			return n;
		},
		card: () => cards.shift()!
	};
}

function hill(figures: Partial<Figures> = {}) {
	const db = open();
	const id = createEntry(db, gm, { kind: 'place', name: 'Radio Hill' });
	startSheet(db, gm, id, { ...OPENING, ...figures });
	const view = () => getCommunity(db, gm, id)!;
	const base = () => view().revision;
	changeByHand(db, gm, id, base(), { do: 'month', label: 'November 2046' });
	return { db, id, view, base };
}

describe('a community sheet', () => {
	it('is the GM’s alone to read whole and to change', () => {
		const { db, id, base } = hill();
		const n = base();
		const tries = [
			() => getCommunity(db, will, id),
			() => startSheet(db, will, id, OPENING),
			() => changeByHand(db, will, id, n, { do: 'note', text: 'Mine' }),
			() => beginRoll(db, will, id, n, 'trade'),
			() => amendRoll(db, will, id, n, {}),
			() => acceptRoll(db, will, id, n, {}),
			() => draftOutcome(db, will, id),
			() => dropRoll(db, will, id, n),
			() => undoLast(db, will, id, n),
			() => shareSheet(db, will, id, true),
			() => saveSheetNotes(db, will, id, n, 'Mine'),
			() => removeSheet(db, will, id)
		];
		for (const t of tries) expect(status(t), String(t)).toBe(403);
		expect(base()).toBe(n);
	});

	it('belongs to a place, once, and starts with figures that can be', () => {
		const db = open();
		const place = createEntry(db, gm, { kind: 'place', name: 'Mill' });
		const band = createEntry(db, gm, { kind: 'organization', name: 'Band' });
		expect(getCommunity(db, gm, place)).toBeUndefined();
		expect(status(() => startSheet(db, gm, band, OPENING))).toBe(400);
		expect(status(() => startSheet(db, gm, place, { ...OPENING, food: 151 }))).toBe(400);
		startSheet(db, gm, place, OPENING);
		expect(status(() => startSheet(db, gm, place, OPENING))).toBe(409);
		expect(getCommunity(db, gm, place)!.state.food).toBe(110);
	});

	it('changes nothing until a roll is accepted, and never rolls it again', () => {
		const { db, id, view, base } = hill({ road: false });
		beginRoll(db, gm, id, base(), 'trade', undefined, luck([8, 2]));
		expect(view().state.food).toBe(110);
		expect(view().draft!.outcome.dice[0]!.faces).toEqual([8, 2]);
		expect(view().draft).toEqual(view().draft);
		// Nothing else is done meanwhile.
		expect(status(() => beginRoll(db, gm, id, base(), 'growth'))).toBe(409);
		expect(status(() => undoLast(db, gm, id, base()))).toBe(409);
		expect(status(() => changeByHand(db, gm, id, base(), { do: 'note', text: 'x' }))).toBe(409);
		expect(acceptRoll(db, gm, id, base(), {}, { note: 'A good fair' })).toBe(true);
		expect(view().state.food).toBe(130);
		expect(view().draft).toBeUndefined();
		undoLast(db, gm, id, base());
		expect(view().state.food).toBe(110);
	});

	it('leaves no mark when a roll is dropped', () => {
		const { db, id, view, base } = hill();
		const before = view().state;
		beginRoll(db, gm, id, base(), 'weeks');
		dropRoll(db, gm, id, base());
		expect(view().state).toEqual(before);
		expect(status(() => dropRoll(db, gm, id, base()))).toBe(409);
		expect(status(() => acceptRoll(db, gm, id, base(), {}))).toBe(409);
	});

	it('shows new dice and questions before they can be accepted', () => {
		const { db, id, view, base } = hill({ road: false });
		const dice = luck([1, 5, 6, 7]);
		beginRoll(db, gm, id, base(), 'trade', undefined, dice);
		expect(acceptRoll(db, gm, id, base(), {}, {}, dice)).toBe(false);
		const parts = { answers: { short: 'parts', stays: '5' } };
		// The answer is there, but nobody had seen what broke.
		expect(acceptRoll(db, gm, id, base(), parts, {}, dice)).toBe(false);
		expect(view().state.shortages).toEqual([]);
		expect(acceptRoll(db, gm, id, base(), parts, {}, dice)).toBe(true);
		expect(view().state.shortages).toMatchObject([{ item: 5 }]);

		beginRoll(db, gm, id, base(), 'haul');
		// How much it is has not been asked yet.
		expect(acceptRoll(db, gm, id, base(), { answers: { goods: 'food' } })).toBe(false);
		expect(acceptRoll(db, gm, id, base(), { answers: { amount: 2 } })).toBe(true);
		expect(view().state.food).toBe(114);
	});

	it('refuses what was asked for on an older view', () => {
		const { db, id, view, base } = hill();
		const old = base();
		changeByHand(db, gm, id, old, { do: 'note', text: 'Snow' });
		expect(status(() => changeByHand(db, gm, id, old, { do: 'note', text: 'Snow' }))).toBe(409);
		expect(view().sheet.history).toHaveLength(2);
	});

	it('goes only when nothing has happened on it', () => {
		const { db, id, view, base } = hill();
		expect(status(() => removeSheet(db, gm, id))).toBe(400);
		undoLast(db, gm, id, base());
		expect(status(() => undoLast(db, gm, id, base()))).toBe(400);
		removeSheet(db, gm, id);
		expect(view()).toBeUndefined();
	});
});

describe('what players see of it', () => {
	const MARK = 'ONLY-THE-GM';

	it('needs both the place and the sheet to be shared', () => {
		const { db, id } = hill();
		const seen = () => status(() => seenCommunity(db, id));
		const listed = () => listSheets(db, will).length;
		expect([seen(), listed()]).toEqual([404, 0]);
		shareSheet(db, gm, id, true);
		expect([seen(), listed()]).toEqual([404, 0]);
		shareEntry(db, gm, id, true);
		expect([seen(), listed()]).toEqual([undefined, 1]);
		shareSheet(db, gm, id, false);
		expect([seen(), listed()]).toEqual([404, 0]);
		expect(listSheets(db, gm)).toHaveLength(1);
		expect(listSheets(db, gm, true)).toHaveLength(0);
		shareSheet(db, gm, id, true);
		removeEntry(db, gm, id);
		expect([seen(), listed(), listSheets(db, gm).length]).toEqual([404, 0, 0]);
		// It comes back unshared.
		unremoveEntry(db, gm, id);
		expect([seen(), listed()]).toEqual([404, 0]);
	});

	it('is everything that has happened, but no note of the GM’s and no roll that waits', () => {
		const { db, id, base } = hill({ road: false });
		shareEntry(db, gm, id, true);
		shareSheet(db, gm, id, true);
		saveSheetNotes(db, gm, id, base(), MARK);
		changeByHand(
			db,
			gm,
			id,
			base(),
			{ do: 'pledge', by: 'community', text: 'Seed corn for the Fort' },
			MARK
		);
		beginRoll(db, gm, id, base(), 'card', undefined, luck([4], ['JC']));
		acceptRoll(db, gm, id, base(), {}, { note: 'Sheep fever', gmNote: MARK });
		const before = seenCommunity(db, id);
		beginRoll(db, gm, id, base(), 'council');
		amendRoll(db, gm, id, base(), {
			answers: { what: MARK, kind: 'force' },
			other: { value: 1, reason: MARK }
		});
		const seen = seenCommunity(db, id);
		expect(seen).toEqual(before);
		expect(JSON.stringify(seen)).not.toContain(MARK);
		expect(getCommunity(db, gm, id)!.asides).toEqual({ 1: MARK, 2: MARK });

		expect(seen.food).toBe(90);
		expect(seen.pledges).toMatchObject([{ text: 'Seed corn for the Fort' }]);
		expect(seen.history.at(-1)).toEqual({
			month: false,
			title: 'J♣: Food shortage',
			lines: ['Food-days −20 (a food shortage): 110 to 90.'],
			note: 'Sheep fever'
		});
		expect(Object.keys(seen).sort()).toEqual([
			'dice',
			'fields',
			'food',
			'history',
			'id',
			'lasting',
			'limit',
			'months',
			'name',
			'pledges',
			'population',
			'scrap',
			'shortages',
			'trade',
			'weeksOut',
			'works'
		]);
	});
});

describe('the forms', () => {
	const form = (fields: Record<string, string>) => {
		const f = new FormData();
		for (const [k, v] of Object.entries(fields)) f.set(k, v);
		return f;
	};

	it('read a waiting roll: ticks, typed dice, a Benny', () => {
		const { db, id, base } = hill();
		beginRoll(db, gm, id, base(), 'trade', undefined, luck([3]));
		const was = draftOutcome(db, gm, id);
		const a = readAmendment(
			form({
				'm:watch': 'on',
				'd:economy:0': '5',
				other: '-1',
				reason: 'mud',
				spend: 'yes',
				benny: 'Don'
			}),
			was
		);
		expect(a).toEqual({
			answers: {},
			dice: { economy: [5] },
			cards: {},
			mods: { road: false, watch: true },
			other: { value: -1, reason: 'mud' },
			benny: 'Don'
		});
		expect(status(() => readAmendment(form({ other: 'lots' }), was))).toBe(400);
	});

	it('read a card as it is said, and refuse what is not one', () => {
		const { db, id, base } = hill();
		beginRoll(db, gm, id, base(), 'card', undefined, luck([], ['5C']));
		const was = draftOutcome(db, gm, id);
		expect(readAmendment(form({ 'c:event': 'ten of hearts' }), was).cards).toEqual({
			event: '10H'
		});
		expect(status(() => readAmendment(form({ 'c:event': 'one of cups' }), was))).toBe(400);
	});

	it('read figures, and never an empty field as a zero', () => {
		const all = {
			population: '650',
			food: '110',
			limit: '150',
			morale: '8',
			economy: '8',
			force: '12',
			road: 'on',
			agreements: ' Fort \n\n',
			'out:herds': 'on',
			fields: '3',
			scrap: '100'
		};
		expect(readFigures(form(all))).toEqual({
			...OPENING,
			agreements: ['Fort'],
			out: { ...OPENING.out, herds: true }
		});
		const db = open();
		const id = createEntry(db, gm, { kind: 'place', name: 'Mill' });
		expect(status(() => startSheet(db, gm, id, readFigures(form({ ...all, food: '' }))))).toBe(400);
	});
});

describe('the migration', () => {
	it('adds the sheets and leaves the places as they were', () => {
		const db = open(15);
		const id = createEntry(db, gm, { kind: 'place', name: 'Radio Hill', gmNotes: 'Kept' });
		const all = () => JSON.stringify(db.prepare('SELECT * FROM world_entries').all());
		const before = all();
		migrate(db);
		expect(all()).toBe(before);
		expect(db.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: schemaVersion });
		startSheet(db, gm, id, OPENING);
		expect(getCommunity(db, gm, id)!.state.population).toBe(650);
	});
});
