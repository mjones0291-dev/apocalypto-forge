import Anthropic from '@anthropic-ai/sdk';
import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { evaluate } from '@sw-char/engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	aiOffered,
	aiSettings,
	costOf,
	MODEL,
	PLAYER_DAILY,
	saveAiSettings,
	spending,
	type AiSettings,
	type Send
} from './ai.ts';
import type { SessionUser } from './auth.ts';
import { bestiaryEntry } from './bestiary.ts';
import {
	assignOwner,
	blankCharacter,
	CharacterError,
	createCharacter,
	getCharacter,
	listCharacters,
	saveCharacter,
	setVisibility
} from './characters.ts';
import { openDb, type Db } from './db.ts';
import { fit, saveWords, systemFor, writeFlavor, type FlavorAnswer } from './flavor.ts';
import { archetypesFor, make, readRequest } from './generator.ts';
import { fromIdea, ideaSystem, wantable } from './idea.ts';
import { rules } from './ruleset.ts';
import { veteran } from './veterans.ts';

const user = (id: string, role: 'gm' | 'player'): SessionUser => ({
	id,
	username: id,
	displayName: id,
	role
});
const gm = user('gm', 'gm');
const will = user('will', 'player');
const pat = user('pat', 'player');

const SETTINGS: AiSettings = {
	access: 'everyone',
	monthlyLimit: 5,
	playerNotes: 'PLAYER-NOTES: the river freezes in November.',
	gmNotes: 'GM-NOTES: the ferryman is a spy.'
};
const words: FlavorAnswer = {
	names: ['Otis Crane', 'Del Rusk', 'Otis Crane', 'Abel Voss'],
	looks: 'A mended coat.',
	manner: 'Talks to his horse.',
	personality: 'Fears the ice.',
	history: 'Came up the river.',
	ties: 'Owes Sleepy for a winter.',
	hooks: ['The debt comes due.', ' ']
};

type Usage = Partial<BetaMessage['usage']>;
const reply = (body: unknown, usage: Usage = {}, more: Partial<BetaMessage> = {}) =>
	({
		model: MODEL,
		stop_reason: 'end_turn',
		content: [{ type: 'text', text: typeof body === 'string' ? body : JSON.stringify(body) }],
		usage: { input_tokens: 1000, output_tokens: 1000, ...usage },
		...more
	}) as BetaMessage;
/** Stands in for Claude, and remembers what it was sent. */
const claude = (body: unknown, usage?: Usage, more?: Partial<BetaMessage>) =>
	vi.fn<Send>(async () => reply(body, usage, more));
const sent = (via: ReturnType<typeof claude>) => JSON.stringify(via.mock.calls);

const status = async (work: () => unknown): Promise<number | undefined> => {
	try {
		await work();
	} catch (err) {
		if (err instanceof CharacterError) return err.status;
		throw err;
	}
	return undefined;
};

let db: Db;
beforeEach(() => {
	db = openDb(':memory:');
	const add = db.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will, pat]) add.run(u.id, u.username, u.displayName, u.role);
	saveAiSettings(db, gm, SETTINGS);
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('who may use it', () => {
	it('is the GM alone until the GM says otherwise, and nobody without a key', () => {
		const fresh = openDb(':memory:');
		expect(aiSettings(fresh)).toMatchObject({ access: 'gm', gmNotes: '' });
		expect([gm, will].map((u) => aiOffered(fresh, u, 'key'))).toEqual([true, false]);
		expect(aiOffered(fresh, gm, '')).toBe(false);
		expect([gm, will].map((u) => aiOffered(db, u, 'key'))).toEqual([true, true]);
		saveAiSettings(db, gm, { ...SETTINGS, access: 'off' });
		expect([gm, will].map((u) => aiOffered(db, u, 'key'))).toEqual([false, false]);
	});

	it('is checked again when they ask', async () => {
		const id = createCharacter(db, will, blankCharacter('Pat'));
		saveAiSettings(db, gm, { ...SETTINGS, access: 'gm' });
		const via = claude(words);
		expect(await status(() => writeFlavor(db, will, id, '', via))).toBe(403);
		expect(await status(() => fromIdea(db, will, 'a rider', {}, via))).toBe(403);
		expect(via).not.toHaveBeenCalled();
	});

	it("keeps the settings to the GM and refuses ones that don't fit", async () => {
		expect(await status(() => saveAiSettings(db, will, SETTINGS))).toBe(403);
		for (const bad of [
			{ monthlyLimit: -1 },
			{ monthlyLimit: NaN },
			{ monthlyLimit: 1000 },
			{ access: 'all' as never },
			{ gmNotes: 'x'.repeat(60_001) }
		])
			expect(await status(() => saveAiSettings(db, gm, { ...SETTINGS, ...bad }))).toBe(400);
	});
});

describe('what Claude is told', () => {
	it("leaves the GM's notes out of a player character, whoever asks", async () => {
		const id = createCharacter(db, gm, veteran('don-wulf')!.doc, { ownerId: will.id });
		for (const u of [gm, will]) {
			const via = claude(words);
			await writeFlavor(db, u, id, 'Give him a dog', via);
			expect(sent(via)).toContain('PLAYER-NOTES');
			expect(sent(via)).toContain('Give him a dog');
			expect(sent(via)).not.toContain('GM-NOTES');
		}
		expect(systemFor('pc', SETTINGS)).toHaveLength(1);
	});

	it("uses them for an NPC or a monster, which only the GM's request can be about", async () => {
		const id = createCharacter(db, gm, bestiaryEntry('covenant-sergeant')!.doc);
		const via = claude(words);
		await writeFlavor(db, gm, id, '', via);
		expect(sent(via)).toContain('GM-NOTES');
		// The part everyone shares comes first, so that both kinds of request can reuse it.
		expect(systemFor('npc', SETTINGS)[0]).toBe(systemFor('pc', SETTINGS)[0]);
		const other = claude(words);
		expect(await status(() => writeFlavor(db, will, id, '', other))).toBe(404);
		expect(other).not.toHaveBeenCalled();
	});

	it("never lets a player read an NPC's ties or notes, which may rest on them", async () => {
		const doc = {
			...bestiaryEntry('covenant-sergeant')!.doc,
			concept: 'A tall man.',
			ties: 'HIDDEN-ties',
			notes: 'HIDDEN-notes',
			source: 'HIDDEN-source'
		};
		const npc = createCharacter(db, gm, doc);
		expect(await status(() => createCharacter(db, gm, doc, { ownerId: will.id }))).toBe(400);
		expect(await status(() => createCharacter(db, will, doc))).toBe(403);
		expect(await status(() => assignOwner(db, gm, npc, will.id))).toBe(400);
		expect(await status(() => getCharacter(db, will, npc))).toBe(404);
		// Shown to players, it is without them wherever it is read; the GM still has it whole.
		setVisibility(db, gm, npc, 'party');
		expect(getCharacter(db, will, npc).doc.concept).toBe('A tall man.');
		expect(JSON.stringify([getCharacter(db, will, npc), listCharacters(db, will)])).not.toMatch(
			/HIDDEN-/
		);
		expect(getCharacter(db, gm, npc).doc).toMatchObject({ notes: 'HIDDEN-notes' });
		const via = claude(words);
		expect(await status(() => writeFlavor(db, will, npc, '', via))).toBe(403);
		expect(via).not.toHaveBeenCalled();
		// Nor can it be turned into a player character once it has them.
		expect(await status(() => saveCharacter(db, gm, npc, 1, { ...doc, kind: 'pc' }))).toBe(400);
	});

	it('names no archetype to a player that is not theirs, nor any notes', () => {
		const text = ideaSystem('player');
		const secret = archetypesFor('gm').filter((a) => a.gm);
		for (const a of secret) expect(text).not.toContain(`\n${a.id}: `);
		expect(text).not.toMatch(/covenant|werewol|sidhe|zombie|Section 24/i);
		expect(ideaSystem('gm')).toContain(`\n${secret[0]!.id}: `);
		for (const role of ['gm', 'player'] as const) expect(ideaSystem(role)).not.toMatch(/-NOTES/);
		expect(wantable('player').length).toBeGreaterThan(80);
	});

	it('writes only for someone who may change the character', async () => {
		const id = createCharacter(db, will, blankCharacter('Will Two'));
		setVisibility(db, will, id, 'party');
		const via = claude(words);
		expect(await status(() => writeFlavor(db, pat, id, '', via))).toBe(403);
		expect(via).not.toHaveBeenCalled();
	});
});

describe('a description', () => {
	it('is a proposal after what was there, and is kept only when saved', async () => {
		const doc = { ...blankCharacter('Pat'), concept: 'A rider.', notes: 'Owes $5.' };
		const id = createCharacter(db, will, doc);
		const p = await writeFlavor(db, will, id, '', claude(words));
		expect(p).toEqual({
			base: 1,
			names: ['Otis Crane', 'Del Rusk', 'Abel Voss'],
			concept: 'A rider.\n\nA mended coat.\n\nTalks to his horse.',
			ties: 'Owes Sleepy for a winter.',
			notes: 'Owes $5.\n\nFears the ice.\n\nCame up the river.\n\nHooks:\n- The debt comes due.'
		});
		expect(getCharacter(db, will, id).version).toBe(1);
		saveWords(db, will, id, p.base, { ...p, name: 'Otis Crane', ties: ' ' });
		const c = getCharacter(db, will, id);
		expect(c.version).toBe(2);
		expect(c.doc).toMatchObject({ name: 'Otis Crane', concept: p.concept, notes: p.notes });
		expect(c.doc.ties).toBeUndefined();
		expect(c.doc.build).toEqual(getCharacter(db, will, id).doc.build);
		// Written from a version that is no longer the newest.
		expect(await status(() => saveWords(db, will, id, 1, { ...p, name: 'X' }))).toBe(409);
	});

	it('can be added to an approved character, whose player cannot rename it', async () => {
		const id = createCharacter(db, gm, veteran('waylon-hamrick')!.doc, { ownerId: will.id });
		db.prepare("UPDATE characters SET status = 'approved' WHERE id = ?").run(id);
		const { name } = getCharacter(db, will, id).doc;
		const p = { concept: 'New.', ties: '', notes: 'New.' };
		expect(await status(() => saveWords(db, will, id, 1, { ...p, name: 'Other' }))).toBe(403);
		saveWords(db, will, id, 1, { ...p, name: '' });
		expect(getCharacter(db, will, id).doc).toMatchObject({ name, concept: 'New.' });
	});

	it('is cut to fit its field at the end of a sentence', () => {
		expect(fit('One. Two. Three.', 100)).toBe('One. Two. Three.');
		expect(fit('One is here. Two is here. Three.', 28)).toBe('One is here. Two is here.');
		expect(fit('x'.repeat(50), 10)).toBe('x'.repeat(10));
	});
});

describe('a sentence', () => {
	const choice = {
		archetype: 'fort-soldier-pc',
		sex: 'woman',
		age: 'young',
		advances: 4,
		standing: 'wild-card',
		wants: ['skill:occult', 'edge:alertness', 'edge:nonsense', 'rubbish']
	};

	it('becomes the address of a legal character close to it', async () => {
		const query = new URLSearchParams(
			await fromIdea(db, gm, ' A deserter  who hears the dead ', {}, claude(choice))
		);
		expect(Object.fromEntries(query)).toMatchObject({
			archetype: 'fort-soldier-pc',
			sex: 'woman',
			age: 'young',
			advances: '4',
			wild: 'yes',
			idea: 'A deserter who hears the dead'
		});
		const { doc } = make(readRequest(query, 'gm'));
		expect(evaluate(doc, rules).issues.filter((i) => i.severity === 'error')).toEqual([]);
	});

	it('is understood whatever capitals the choices come back in', async () => {
		const loud = { ...choice, archetype: 'Fort-Soldier-PC', sex: 'Woman', age: 'Young' };
		const query = await fromIdea(db, gm, 'a deserter', {}, claude(loud));
		expect(query).toMatch(/^archetype=fort-soldier-pc&sex=woman&age=young/);
	});

	it('finds what it asks for far more often than one roll does', async () => {
		const want = 'edge:alertness';
		const has = (query: string) =>
			evaluate(make(readRequest(new URLSearchParams(query), 'gm')).doc, rules).state.edges.some(
				(e) => `edge:${e.id}` === want
			);
		const answer = claude({ ...choice, advances: 8, wants: [want] });
		const found = [];
		for (let i = 0; i < 5; i++) found.push(has(await fromIdea(db, gm, 'watchful', {}, answer)));
		expect(found.filter(Boolean).length).toBeGreaterThanOrEqual(4);
	});

	it("gives a player nothing of the GM's, whatever comes back", async () => {
		const secret = archetypesFor('gm').find((a) => a.gm)!;
		const via = claude({ ...choice, archetype: secret.id });
		expect(await status(() => fromIdea(db, will, 'a monster', { kind: 'npc' }, via))).toBe(503);
		const query = await fromIdea(db, will, 'a soldier', { kind: 'npc' }, claude(choice));
		expect(query).not.toMatch(/wild=|kind=/);
		expect(readRequest(new URLSearchParams(query), 'player').kind).toBe('pc');
		expect(await status(() => fromIdea(db, will, '   ', {}, via))).toBe(400);
	});
});

describe('what it costs', () => {
	const log = () =>
		db.prepare('SELECT outcome, cost, input_tokens, output_tokens FROM ai_calls ORDER BY id').all();
	const seed = async (u: SessionUser) => createCharacter(db, u, blankCharacter('Pat'));

	it('is counted by model and kind of token, and every attempt of a fallback', () => {
		const usage = (u: Usage) => reply({}, u).usage;
		expect(costOf(usage({}), MODEL)).toBe(24_000);
		expect(
			costOf(usage({ cache_creation_input_tokens: 1000, cache_read_input_tokens: 1000 }), MODEL)
		).toBe(29_200);
		const attempt = { input_tokens: 1000, output_tokens: 0 };
		expect(
			costOf(
				usage({
					iterations: [
						{ type: 'message', model: MODEL, ...attempt },
						{ type: 'fallback_message', model: 'claude-opus-4-8', ...attempt }
					] as never
				}),
				'claude-opus-4-8'
			)
		).toBe(9_000);
	});

	it('is logged, and stops at the limit for the month', async () => {
		const id = await seed(gm);
		saveAiSettings(db, gm, { ...SETTINGS, monthlyLimit: 0.03 });
		await writeFlavor(db, gm, id, '', claude(words));
		await writeFlavor(db, gm, id, '', claude(words));
		expect(spending(db)).toEqual({ month: 0.048, by: [{ name: 'gm', calls: 2, cost: 0.048 }] });
		const via = claude(words);
		expect(await status(() => writeFlavor(db, gm, id, '', via))).toBe(429);
		expect(via).not.toHaveBeenCalled();
		// Last month's is last month's.
		db.exec('UPDATE ai_calls SET at = at - 32 * 86400000');
		expect(await status(() => writeFlavor(db, gm, id, '', via))).toBeUndefined();
	});

	it('is one request at a time for each user, and so many a day for a player', async () => {
		const id = await seed(will);
		let release = () => {};
		const slow: Send = () => new Promise((done) => (release = () => done(reply(words))));
		const first = writeFlavor(db, will, id, '', slow);
		expect(await status(() => writeFlavor(db, will, id, '', claude(words)))).toBe(429);
		expect(spending(db).month).toBe(0.2);
		release();
		await first;
		const add = db.prepare(
			"INSERT INTO ai_calls (user_id, purpose, at, outcome, cost) VALUES ('will', 'flavor', ?, 'done', 0)"
		);
		for (let i = 1; i < PLAYER_DAILY; i++) add.run(Date.now());
		expect(await status(() => writeFlavor(db, will, id, '', claude(words)))).toBe(429);
	});

	it('is counted for a refusal or an unreadable answer, which change nothing', async () => {
		const id = await seed(gm);
		const tries = [
			claude('{"names": ["Ot', {}, { stop_reason: 'refusal' }),
			claude('{"names": ["Ot', {}, { stop_reason: 'max_tokens' }),
			claude('not JSON'),
			claude({ names: [] })
		];
		for (const via of tries) expect(await status(() => writeFlavor(db, gm, id, '', via))).toBe(503);
		expect(log()).toMatchObject([
			{ outcome: 'refusal', cost: 24_000 },
			{ outcome: 'max_tokens', cost: 24_000 },
			{ outcome: 'unreadable', cost: 24_000 },
			{ outcome: 'unreadable', cost: 24_000 }
		]);
		expect(getCharacter(db, gm, id).version).toBe(1);
	});

	it('is nothing when the API turns it away, and the player is not told why', async () => {
		const id = await seed(will);
		const via: Send = async () => {
			throw new Anthropic.AuthenticationError(401, {}, 'invalid x-api-key', new Headers());
		};
		const said = async (u: SessionUser) => {
			try {
				await writeFlavor(db, u, id, '', via);
			} catch (err) {
				return (err as Error).message;
			}
			return '';
		};
		expect(await said(gm)).toMatch(/ANTHROPIC_API_KEY/);
		expect(await said(will)).toBe('AI writing is not working at the moment. Tell the GM.');
		expect(spending(db).month).toBe(0);
		const lost: Send = async () => {
			throw new Anthropic.APIUserAbortError();
		};
		expect(await status(() => writeFlavor(db, gm, id, '', lost))).toBe(503);
		expect(spending(db).month).toBe(0.06);
	});
});

describe('the request itself', () => {
	it('is one the current model accepts', async () => {
		const id = createCharacter(db, gm, blankCharacter('Pat'));
		const via = claude(words);
		await writeFlavor(db, gm, id, '', via);
		const p = via.mock.calls[0]![0];
		expect(p).toMatchObject({
			model: MODEL,
			fallbacks: 'default',
			betas: ['server-side-fallback-2026-07-01'],
			output_config: { effort: 'low', format: { type: 'json_schema' } }
		});
		for (const gone of ['thinking', 'temperature', 'top_p', 'top_k', 'tool_choice'])
			expect(p).not.toHaveProperty(gone);
		const schema = (p.output_config!.format as { schema: Record<string, unknown> }).schema;
		expect(schema).toMatchObject({ type: 'object', additionalProperties: false });
	});
});
