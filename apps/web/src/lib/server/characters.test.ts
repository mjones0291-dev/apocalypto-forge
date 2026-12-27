import { evaluate, type CharacterDoc } from '@sw-char/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import { bestiaryEntry } from './bestiary.ts';
import {
	answerImplants,
	approveCharacter,
	approveItem,
	assignOwner,
	blankCharacter,
	CharacterError,
	cloneCharacter,
	createCharacter,
	getCharacter,
	grantAdvance,
	listCharacters,
	listRemoved,
	listVersions,
	removeCharacter,
	reopenCharacter,
	restoreVersion,
	saveCharacter,
	setVisibility,
	submitCharacter,
	summarize,
	unremoveCharacter
} from './characters.ts';
import { openDb, type Db } from './db.ts';
import { rules } from './ruleset.ts';
import { section16 } from './section-16.test-data.ts';
import { veteran, veterans } from './veterans.ts';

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

beforeEach(() => {
	db = openDb(':memory:');
	const add = db.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will, mike]) add.run(u.id, u.username, u.displayName, u.role);
});

type Ledger = Extract<CharacterDoc['build'], { mode: 'ledger' }>;
const ledger = (d: CharacterDoc) => d.build as Ledger;
const status = (work: () => unknown): number | undefined => {
	try {
		work();
	} catch (err) {
		if (err instanceof CharacterError) return err.status;
		throw err;
	}
	return undefined;
};
/** A veteran with Advances still open, as those saved before 22 December 2026 are. */
const add = (id: string, owner = will) =>
	createCharacter(db, owner, section16(id), { veteran: id });
/** The stored character with a change made to a deep copy. */
const changed = (id: string, change: (d: CharacterDoc) => void) => {
	const c = getCharacter(db, gm, id);
	const doc = structuredClone(c.doc);
	change(doc);
	return { base: c.version, doc };
};
const save = (u: SessionUser, id: string, change: (d: CharacterDoc) => void) => {
	const { base, doc } = changed(id, change);
	return saveCharacter(db, u, id, base, doc);
};

describe('veterans', () => {
	it('are bundled, and each player character is legal', () => {
		expect(veterans).toHaveLength(7);
		for (const v of veterans.filter((v) => v.doc.kind === 'pc'))
			expect([v.id, evaluate(v.doc, rules).ok]).toEqual([v.id, true]);
	});
});

describe('a veteran in play', () => {
	const errors = (d: CharacterDoc) =>
		evaluate(d, rules).issues.filter((i) => i.severity === 'error');

	it("starts as the player's own sheet has it, and all of it is the player's to change", () => {
		for (const v of veterans.filter((v) => v.doc.kind === 'pc')) {
			const id = createCharacter(db, will, v.doc, { veteran: v.id });
			const c = getCharacter(db, will, id);
			expect(c.doc.build).toEqual(v.doc.build);
			expect([c.doc.setAdvances, c.doc.targetAdvances]).toEqual([undefined, 18]);
			expect(ledger(c.doc).advances).toHaveLength(v.id === 'blessed-healer' ? 14 : 18);
			expect(errors(c.doc)).toEqual([]);
			submitCharacter(db, will, id);
		}
		const id = createCharacter(db, will, veteran('don-wulf')!.doc, { veteran: 'don-wulf' });
		// Other legal choices for a skill Advance the record leaves unnamed, for the last Advance,
		// and at creation.
		const doc = save(will, id, (d) => {
			ledger(d).advances[10] = { skills: ['driving', 'stealth'] };
			ledger(d).advances[17] = { edge: 'brawler' };
			ledger(d).creation.coreSkill = 'riding';
		}).doc;
		expect(ledger(doc).advances).toHaveLength(18);
		expect(ledger(doc).advances[10]).toEqual({ skills: ['driving', 'stealth'] });
		expect(ledger(doc).advances[17]).toMatchObject({ edge: 'brawler' });
		expect(ledger(doc).creation.coreSkill).toBe('riding');
	});

	it('is held to the rules: a change that costs a later Edge its requirement is not submitted', () => {
		const id = add('don-wulf');
		const before = getCharacter(db, will, id).doc;
		expect(errors(before)).toEqual([]);
		const { advances } = ledger(before);
		const marksman = advances.findIndex((a) => 'edge' in a && a.edge === 'marksman');
		expect(marksman).toBe(4);
		const doc = save(will, id, (d) => (ledger(d).advances[marksman] = { edge: 'alertness' })).doc;
		// Crack Shot, four Advances later, needs Marksman.
		expect(errors(doc).map((i) => [i.at, i.ref])).toEqual([['Advance 9', 'edge:crack-shot']]);
		expect(status(() => submitCharacter(db, will, id))).toBe(400);
		save(will, id, (d) => (ledger(d).advances[marksman] = advances[marksman]!));
		submitCharacter(db, will, id);
	});

	it('keeps its implants and their Strain Limit, whatever the player does', () => {
		const id = add('don-wulf');
		const doc = save(will, id, (d) => {
			d.augmentations = [];
			ledger(d).creation.attributes.spirit = 4;
			ledger(d).advances = [];
		}).doc;
		expect(doc.augmentations).toEqual(section16('don-wulf').augmentations);
		expect(errors(doc).length).toBeGreaterThan(0);
		expect(status(() => submitCharacter(db, will, id))).toBe(400);
	});

	it('has 18 Advances until the GM says otherwise', () => {
		const id = add('don-wulf');
		expect(save(will, id, (d) => (d.targetAdvances = 40)).doc.targetAdvances).toBe(18);
		expect(save(gm, id, (d) => (d.targetAdvances = 20)).doc.targetAdvances).toBe(20);
	});
});

describe('who sees what', () => {
	it('shows a player only their own and what the party shares', () => {
		const id = add('waylon-hamrick');
		expect(listCharacters(db, mike)).toHaveLength(0);
		expect(status(() => getCharacter(db, mike, id))).toBe(404);
		expect(listCharacters(db, gm)).toHaveLength(1);
		setVisibility(db, will, id, 'party');
		expect(listCharacters(db, mike)).toHaveLength(1);
		expect(status(() => save(mike, id, (d) => (d.name = 'Mine')))).toBe(403);
		expect(status(() => setVisibility(db, mike, id, 'owner'))).toBe(403);
		expect(status(() => listVersions(db, mike, id))).toBe(403);
		// What is shared can be taken back.
		setVisibility(db, will, id, 'owner');
		expect(listCharacters(db, mike)).toHaveLength(0);
		expect(status(() => getCharacter(db, mike, id))).toBe(404);
	});

	it("lets the GM share a player's character, and either of them stop it", () => {
		const id = add('waylon-hamrick');
		expect(getCharacter(db, gm, id).visibility).toBe('owner');
		expect(listCharacters(db, mike)).toHaveLength(0);
		setVisibility(db, gm, id, 'party');
		expect(listCharacters(db, mike)).toHaveLength(1);
		setVisibility(db, will, id, 'owner');
		expect(listCharacters(db, mike)).toHaveLength(0);
		setVisibility(db, will, id, 'party');
		setVisibility(db, gm, id, 'owner');
		expect(listCharacters(db, mike)).toHaveLength(0);
	});

	it("shows players what the GM shows of the GM's own, to read only", () => {
		const npc = createCharacter(db, gm, veteran('hoppon')!.doc);
		const pc = createCharacter(db, gm, veteran('don-wulf')!.doc);
		const hidden = createCharacter(db, gm, bestiaryEntry('wolf')!.doc);
		expect(listCharacters(db, will)).toEqual([]);
		// Any GM may show them, not only the one who made them.
		db.prepare(
			"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES ('gm2', 'gm2', 'gm2', 'x', 'gm', 0)"
		).run();
		for (const id of [npc, pc]) setVisibility(db, user('gm2', 'gm'), id, 'party');
		expect(
			listCharacters(db, will)
				.map((c) => c.id)
				.sort()
		).toEqual([npc, pc].sort());
		expect(status(() => getCharacter(db, will, hidden))).toBe(404);
		expect(status(() => save(will, npc, (d) => (d.name = 'Mine')))).toBe(403);
		expect(status(() => setVisibility(db, will, npc, 'owner'))).toBe(403);
		expect(status(() => removeCharacter(db, will, npc))).toBe(403);
		setVisibility(db, gm, npc, 'owner');
		expect(status(() => getCharacter(db, will, npc))).toBe(404);
	});

	it('is not shared by a new player until they choose to', () => {
		const id = createCharacter(db, gm, veteran('don-wulf')!.doc);
		setVisibility(db, gm, id, 'party');
		assignOwner(db, gm, id, 'gm');
		expect(listCharacters(db, mike)).toHaveLength(1);
		assignOwner(db, gm, id, 'will');
		expect(listCharacters(db, mike)).toHaveLength(0);
		setVisibility(db, will, id, 'party');
		expect(listCharacters(db, mike)).toHaveLength(1);
	});
});

describe('saving', () => {
	it('keeps every version and refuses a stale one', () => {
		const id = add('waylon-hamrick');
		const { base, doc } = changed(id, (d) => (d.concept = 'one'));
		expect(saveCharacter(db, will, id, base, doc).version).toBe(2);
		expect(status(() => saveCharacter(db, will, id, base, doc))).toBe(409);
		expect(listVersions(db, will, id).map((v) => v.version)).toEqual([2, 1]);
		expect(restoreVersion(db, will, id, 1).doc.concept).toBeUndefined();
		expect(getCharacter(db, will, id).version).toBe(3);
	});

	it('refuses what is not a character', () => {
		const id = add('waylon-hamrick');
		expect(status(() => saveCharacter(db, will, id, 1, { name: 'x' }))).toBe(400);
		expect(status(() => save(will, id, (d) => (d.ruleset = 'other')))).toBe(400);
	});

	it('saves work in progress that breaks rules, but does not submit it', () => {
		const id = createCharacter(db, will, blankCharacter('New'));
		save(will, id, (d) => ledger(d).advances.push({ edge: 'marksman' }));
		expect(status(() => submitCharacter(db, will, id))).toBe(400);
	});
});

describe("a new character's level", () => {
	const target = (id: string) => getCharacter(db, gm, id).doc.targetAdvances;

	it('is any the player likes, and can change while they build', () => {
		expect(blankCharacter('New').targetAdvances).toBe(0);
		const id = createCharacter(db, will, blankCharacter('New', 'pc', 18));
		expect(target(id)).toBe(18);
		for (const n of [0, 5, 23]) {
			save(will, id, (d) => (d.targetAdvances = n));
			expect(target(id)).toBe(n);
		}
	});

	it('is settled once the GM approves the character', () => {
		const id = createCharacter(db, will, { ...section16('don-wulf'), setAdvances: undefined });
		save(will, id, (d) => (d.targetAdvances = ledger(d).advances.length));
		submitCharacter(db, will, id);
		approveCharacter(db, gm, id);
		const n = target(id)!;
		save(will, id, (d) => (d.targetAdvances = n + 5));
		expect(target(id)).toBe(n);
		// What the GM then grants is one Advance, not a free hand.
		grantAdvance(db, gm, id);
		save(will, id, (d) => (d.targetAdvances = n + 5));
		expect(target(id)).toBe(n + 1);
	});
});

describe('what a player may not change', () => {
	it("keeps the GM's fields as stored", () => {
		const id = add('anathema-vice', mike);
		const before = getCharacter(db, gm, id).doc;
		const after = save(mike, id, (d) => {
			d.kind = 'npc';
			d.wildCard = false;
			d.approvals = [{ ref: 'power:locate', reason: 'I say so' }];
			d.overrides = [{ stat: 'pp', value: 99, reason: 'mine' }] as never;
			d.targetAdvances = 40;
			d.setAdvances = 0;
			d.augmentations = [];
			d.concept = 'Mambo';
		}).doc;
		expect(after).toEqual({ ...before, concept: 'Mambo' });
	});

	it('sends the implants a player asks for to the GM, and changes nothing until then', () => {
		const id = add('don-wulf');
		const before = getCharacter(db, gm, id).doc;
		const jack = { id: 'data-jack', type: 'cyber' as const };
		const wanted = [...before.augmentations.slice(1), jack];
		const ask = () => save(will, id, (d) => (d.implantsAsked = wanted)).doc;

		expect(ask()).toEqual({ ...before, implantsAsked: wanted });
		expect(status(() => answerImplants(db, will, id, true))).toBe(403);
		answerImplants(db, gm, id, false);
		expect(getCharacter(db, gm, id).doc).toEqual(before);
		expect(status(() => answerImplants(db, gm, id, true))).toBe(400);

		ask();
		answerImplants(db, gm, id, true);
		expect(getCharacter(db, gm, id).doc).toEqual({ ...before, augmentations: wanted });
	});

	it('lets the player of an approved character ask, and take it back', () => {
		const id = add('waylon-hamrick');
		save(will, id, (d) => (d.targetAdvances = ledger(d).advances.length));
		save(gm, id, (d) => (d.targetAdvances = ledger(d).advances.length));
		submitCharacter(db, will, id);
		approveCharacter(db, gm, id);
		const jack = { id: 'data-jack', type: 'cyber' as const };
		const { augmentations } = getCharacter(db, gm, id).doc;
		save(will, id, (d) => (d.implantsAsked = [jack]));
		expect(getCharacter(db, gm, id)).toMatchObject({ status: 'approved' });
		expect(getCharacter(db, gm, id).doc.implantsAsked).toEqual([jack]);
		// Asking for what is there already is asking for nothing.
		expect(save(will, id, (d) => (d.implantsAsked = augmentations)).doc.implantsAsked).toBe(
			undefined
		);
		save(will, id, (d) => (d.implantsAsked = [jack]));
		expect(save(will, id, (d) => delete d.implantsAsked).doc.implantsAsked).toBeUndefined();
	});

	it("forgets the request when the GM changes the implants, and not at the GM's other changes", () => {
		const id = add('don-wulf');
		save(will, id, (d) => (d.implantsAsked = []));
		expect(save(gm, id, (d) => (d.concept = 'x')).doc.implantsAsked).toEqual([]);
		expect(save(gm, id, (d) => d.augmentations.pop()).doc.implantsAsked).toBeUndefined();
	});

	it('takes the load and the layers from the player, on an approved character too', () => {
		const id = add('anathema-vice', mike);
		save(gm, id, (d) => (d.targetAdvances = ledger(d).advances.length));
		approveCharacter(db, gm, id);
		const doc = save(mike, id, (d) => {
			d.carry = [{ item: 'thirteen candles', left: true }];
			d.worn = { armor: ['leather-jacket', 'cloth-jacket'], top: ['leather-jacket'] };
		}).doc;
		expect(evaluate(doc, rules).burden.carried).toBe(32.5);
		expect(summarize(getCharacter(db, mike, id)).pace).toBe(6);
		expect(getCharacter(db, mike, id).status).toBe('approved');
		expect(save(mike, id, (d) => delete d.carry).doc.carry).toBeUndefined();
		expect(summarize(getCharacter(db, mike, id)).pace).toBe(4);
	});

	it('refuses to change creation or an Advance the GM has set', () => {
		const id = add('don-wulf');
		save(gm, id, (d) => (d.setAdvances = 16));
		const refuse = (change: (d: CharacterDoc) => void) =>
			expect(status(() => save(will, id, change))).toBe(403);
		refuse((d) => (ledger(d).creation.attributes.vigor = 12));
		refuse((d) => ledger(d).creation.edges.push({ id: 'luck' }));
		refuse((d) => (ledger(d).advances[4] = { edge: 'luck' }));
		refuse((d) => ledger(d).advances.shift());
		refuse((d) => (ledger(d).advances.length = 3));
		expect(getCharacter(db, gm, id).version).toBe(2);
	});

	it('lets the player take open Advances and fill what the set ones leave open', () => {
		const don = add('don-wulf');
		const c = save(will, don, (d) => ledger(d).advances.push({ edge: 'soldier' }));
		expect(ledger(c.doc).advances).toHaveLength(17);

		const anathema = add('anathema-vice');
		const language = (d: CharacterDoc) =>
			ledger(d).creation.skills.find((s) => s.id === 'language')!;
		const named = save(will, anathema, (d) => (language(d).text = 'Haitian Creole'));
		expect(language(named.doc).text).toBe('Haitian Creole');

		// Lars's v2.1 sheet leaves one power of New Powers open.
		const lars = createCharacter(db, will, { ...section16('lars-jorgenson'), setAdvances: 18 });
		const powers = (d: CharacterDoc) => {
			const a = ledger(d).advances.findLast((x) => 'edge' in x && x.edge === 'new-powers')!;
			if (!('edge' in a)) throw new Error('not an Edge');
			return a.powers!;
		};
		save(will, lars, (d) => powers(d).push('deflection'));
		// The player's own pick can still change; the power already set may not.
		save(will, lars, (d) => (powers(d)[1] = 'relief'));
		expect(status(() => save(will, lars, (d) => (powers(d)[0] = 'deflection')))).toBe(403);
	});

	it("settles what the GM changes, and leaves the player's own pick open otherwise", () => {
		const id = add('don-wulf');
		save(will, id, (d) => ledger(d).advances.push({ edge: 'soldier' }));
		save(gm, id, (d) => (d.notes = 'checked'));
		save(will, id, (d) => (ledger(d).advances[16] = { edge: 'luck' }));
		save(gm, id, (d) => (d.setAdvances = 17));
		expect(status(() => save(will, id, (d) => ledger(d).advances.pop()))).toBe(403);
	});

	it('leaves everything open to the GM', () => {
		const id = add('don-wulf');
		save(gm, id, (d) => (ledger(d).creation.attributes.vigor = 6));
		expect(ledger(getCharacter(db, will, id).doc).creation.attributes.vigor).toBe(6);
	});
});

describe('the GM and the status', () => {
	it('submits, approves, locks and grants an Advance', () => {
		const id = add('don-wulf');
		save(will, id, (d) =>
			ledger(d).advances.push({ edge: 'soldier' }, { edge: 'professional', choice: 'shooting' })
		);
		submitCharacter(db, will, id);
		expect(status(() => approveCharacter(db, will, id))).toBe(403);
		approveCharacter(db, gm, id);
		expect(getCharacter(db, will, id).status).toBe('approved');

		// Settled, but gear and notes still change in play.
		expect(status(() => save(will, id, (d) => ledger(d).advances.pop()))).toBe(403);
		expect(status(() => save(will, id, (d) => (d.worn = { armor: ['talos'] })))).toBe(403);
		expect(save(will, id, (d) => d.gear.push('a tin cup')).doc.gear).toContain('a tin cup');
		expect(getCharacter(db, will, id).status).toBe('approved');

		expect(status(() => grantAdvance(db, will, id))).toBe(403);
		grantAdvance(db, gm, id);
		const c = getCharacter(db, will, id);
		expect([c.status, c.doc.targetAdvances, c.doc.setAdvances]).toEqual(['draft', 19, 18]);
		expect(summarize(c).openAdvances).toBe(1);
	});

	it('reopens with everything open that was open before', () => {
		const id = add('waylon-hamrick');
		save(will, id, (d) => ledger(d).advances.push({ attribute: 'vigor' }));
		approveCharacter(db, gm, id);
		expect(status(() => save(will, id, (d) => ledger(d).advances.pop()))).toBe(403);
		expect(status(() => reopenCharacter(db, will, id))).toBe(403);
		reopenCharacter(db, gm, id);
		expect(ledger(save(will, id, (d) => ledger(d).advances.pop()).doc).advances).toHaveLength(16);
		expect(ledger(save(will, id, (d) => ledger(d).advances.pop()).doc).advances).toHaveLength(15);
	});

	it('takes a submitted character back when the player changes it', () => {
		const id = add('waylon-hamrick');
		submitCharacter(db, will, id);
		save(gm, id, (d) => (d.notes = 'GM note'));
		expect(getCharacter(db, will, id).status).toBe('submitted');
		save(will, id, (d) => (d.concept = 'x'));
		expect(getCharacter(db, will, id).status).toBe('draft');
	});

	it('waits on what needs the GM', () => {
		const id = add('waylon-hamrick');
		save(will, id, (d) => (d.worn = { armor: ['republic-concealable-armor'] }));
		submitCharacter(db, will, id);
		expect(status(() => approveCharacter(db, gm, id))).toBe(400);
		const ref = 'armor:republic-concealable-armor';
		expect(status(() => approveItem(db, will, id, ref, 'please'))).toBe(403);
		expect(status(() => approveItem(db, gm, id, 'edge:luck', ''))).toBe(400);
		approveItem(db, gm, id, ref, 'Issued by the Republic.');
		approveCharacter(db, gm, id);
		expect(getCharacter(db, gm, id).status).toBe('approved');
	});

	it("takes armor of the player's own making only with the GM's agreement", () => {
		const id = add('waylon-hamrick');
		const plate = (armor: number) => ({ armor: [{ name: 'Plate', armor, covers: ['torso'] }] });
		save(will, id, (d) => (d.worn = plate(4) as never));
		expect(status(() => approveCharacter(db, gm, id))).toBe(400);
		approveItem(db, gm, id, 'armor:Plate+4:torso', 'Seen in play.');
		approveCharacter(db, gm, id);
		// The agreement was to +4.
		expect(status(() => save(will, id, (d) => (d.worn = plate(20) as never)))).toBe(403);
	});

	it('assigns, clones, removes and restores', () => {
		const id = add('waylon-hamrick', gm);
		expect(status(() => assignOwner(db, will, id, 'will'))).toBe(403);
		expect(status(() => assignOwner(db, gm, id, 'nobody'))).toBe(400);
		assignOwner(db, gm, id, 'will');
		expect(listCharacters(db, will)).toHaveLength(1);
		expect(status(() => cloneCharacter(db, will, id))).toBe(403);
		expect(getCharacter(db, gm, cloneCharacter(db, gm, id)).doc.name).toBe('Waylon Hamrick (copy)');
		expect(status(() => removeCharacter(db, mike, id))).toBe(404);
		removeCharacter(db, will, id);
		expect(listCharacters(db, will)).toHaveLength(0);
		expect(status(() => listRemoved(db, will))).toBe(403);
		unremoveCharacter(db, gm, listRemoved(db, gm)[0]!.id);
		expect(listCharacters(db, will)).toHaveLength(1);
	});

	it('keeps NPCs and monsters with the GM', () => {
		const wolf = bestiaryEntry('wolf')!.doc;
		expect(status(() => createCharacter(db, will, wolf))).toBe(403);
		expect(status(() => createCharacter(db, will, blankCharacter('x', 'npc')))).toBe(403);
		expect(status(() => createCharacter(db, gm, wolf, { ownerId: 'will' }))).toBe(400);
		const id = createCharacter(db, gm, wolf);
		expect(status(() => assignOwner(db, gm, id, 'will'))).toBe(400);
		expect(status(() => getCharacter(db, will, id))).toBe(404);
		expect(listCharacters(db, will)).toEqual([]);
		// It may turn from monster to NPC, but not into a player character.
		save(gm, id, (d) => (d.kind = 'npc'));
		expect(status(() => save(gm, id, (d) => (d.kind = 'pc')))).toBe(400);
	});

	it("ignores abilities in a player's save", () => {
		const id = add('waylon-hamrick');
		save(will, id, (d) => {
			d.abilities = [{ id: 'hardy' }];
			d.source = 'mine';
		});
		const { doc } = getCharacter(db, will, id);
		expect(doc.abilities).toBeUndefined();
		expect(doc.source).toBeUndefined();
	});

	it('shows the number the GM keeps on the roster', () => {
		const id = createCharacter(db, gm, bestiaryEntry('glory-winter')!.doc);
		expect(summarize(getCharacter(db, gm, id))).toMatchObject({ toughness: '8', parry: 5 });
	});

	it('lets only the GM create a character for someone else', () => {
		expect(status(() => createCharacter(db, will, blankCharacter('x'), { ownerId: 'mike' }))).toBe(
			403
		);
	});
});
