import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type {
	BetaMessage,
	BetaTextBlockParam,
	BetaUsage,
	MessageCreateParamsNonStreaming
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { z } from 'zod';
import type { SessionUser } from './auth.ts';
import { CharacterError, gmOnly } from './characters.ts';
import { config } from './config.ts';
import type { Db } from './db.ts';

/**
 * The one door to the Claude API: who may use it, what it may cost, and a log of what it did.
 * It is asked for words and choices only. Every number on a sheet comes from the engine.
 */
export const MODEL = 'claude-opus-5-5';

// ---- the GM's settings --------------------------------------------------------

export const ACCESS = ['off', 'gm', 'everyone'] as const;
export type Access = (typeof ACCESS)[number];

export interface AiSettings {
	access: Access;
	/** US dollars in a calendar month (UTC). */
	monthlyLimit: number;
	/** What anyone at the table may know. */
	playerNotes: string;
	/** What only the GM knows: never sent for a character a player can read. */
	gmNotes: string;
}

export const MAX_NOTES = 60_000;
export const MAX_LIMIT = 100;
const USUAL: AiSettings = { access: 'gm', monthlyLimit: 5, playerNotes: '', gmNotes: '' };

export function aiSettings(db: Db): AiSettings {
	const row = db.prepare("SELECT value FROM settings WHERE key = 'ai'").get() as
		{ value: string } | undefined;
	return row ? { ...USUAL, ...(JSON.parse(row.value) as Partial<AiSettings>) } : USUAL;
}

export function saveAiSettings(db: Db, user: SessionUser, next: AiSettings): void {
	gmOnly(user);
	if (!ACCESS.includes(next.access)) throw new CharacterError(400, 'Choose who may use it.');
	if (!(next.monthlyLimit >= 0 && next.monthlyLimit <= MAX_LIMIT))
		throw new CharacterError(400, `Give a limit from $0 to $${MAX_LIMIT}.`);
	const notes = (text: string) => text.replace(/\r\n/g, '\n').trim();
	const clean: AiSettings = {
		access: next.access,
		monthlyLimit: next.monthlyLimit,
		playerNotes: notes(next.playerNotes),
		gmNotes: notes(next.gmNotes)
	};
	for (const text of [clean.playerNotes, clean.gmNotes])
		if (text.length > MAX_NOTES)
			throw new CharacterError(400, `Keep each set of notes under ${MAX_NOTES} characters.`);
	db.prepare(
		`INSERT INTO settings (key, value) VALUES ('ai', ?)
		 ON CONFLICT (key) DO UPDATE SET value = excluded.value`
	).run(JSON.stringify(clean));
}

/** Whether to offer it to this user at all. */
export function aiOffered(db: Db, user: SessionUser, key = config.anthropicKey): boolean {
	const { access } = aiSettings(db);
	return !!key && (access === 'everyone' || (access === 'gm' && user.role === 'gm'));
}

// ---- what it costs ------------------------------------------------------------

/** US dollars for a million tokens, which is millionths of a dollar for one. */
const PRICES: Record<string, { input: number; write: number; read: number; output: number }> = {
	[MODEL]: { input: 4, write: 5, read: 0.2, output: 20 },
	'claude-opus-4-8': { input: 5, write: 6.25, read: 0.5, output: 25 }
};
/** For a model not listed, which only a refusal's fallback could be: no less than it can cost. */
const DEAREST = { input: 10, write: 12.5, read: 1, output: 50 };

type Counts = Pick<
	BetaUsage,
	'input_tokens' | 'output_tokens' | 'cache_creation_input_tokens' | 'cache_read_input_tokens'
>;

/** Millionths of a dollar. After a refusal each model that ran is billed, so each is counted. */
export function costOf(usage: BetaUsage, model: string): number {
	const parts: (Counts & { model?: string | null })[] = usage.iterations?.length
		? usage.iterations
		: [{ ...usage, model }];
	return Math.ceil(
		parts.reduce((sum, u) => {
			const p = PRICES[u.model ?? MODEL] ?? DEAREST;
			return (
				sum +
				u.input_tokens * p.input +
				(u.cache_creation_input_tokens ?? 0) * p.write +
				(u.cache_read_input_tokens ?? 0) * p.read +
				u.output_tokens * p.output
			);
		}, 0)
	);
}

/** Held against the limit while a request runs: more than one costs. */
const HOLD = 200_000;
/** What a request that never came back is taken to have cost. */
const UNANSWERED = 60_000;
/** A request still marked as running after this long was cut off by a restart. */
const STALE = 2 * 60_000;
export const PLAYER_DAILY = 20;

const monthStart = (now: number) => {
	const d = new Date(now);
	return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};

export interface Spending {
	/** US dollars. */
	month: number;
	by: { name: string; calls: number; cost: number }[];
}

export function spending(db: Db, now = Date.now()): Spending {
	const rows = db
		.prepare(
			`SELECT COALESCE(u.display_name, 'Someone removed') AS name, COUNT(*) AS calls,
				SUM(a.cost) AS cost
			 FROM ai_calls a LEFT JOIN users u ON u.id = a.user_id
			 WHERE a.at >= ? GROUP BY a.user_id ORDER BY cost DESC`
		)
		.all(monthStart(now)) as unknown as Spending['by'];
	const by = rows.map((r) => ({ ...r, cost: r.cost / 1e6 }));
	return { month: by.reduce((n, r) => n + r.cost, 0), by };
}

/** Refuse a request that is not allowed or not affordable; otherwise log it as running. */
function begin(db: Db, user: SessionUser, purpose: string, now: number): number {
	if (!aiOffered(db, user, 'any')) throw new CharacterError(403, 'AI writing is not open to you.');
	const count = (sql: string, ...values: (string | number)[]) =>
		(db.prepare(`SELECT COUNT(*) AS n FROM ai_calls WHERE ${sql}`).get(...values) as { n: number })
			.n;
	if (count("user_id = ? AND outcome = 'running' AND at > ?", user.id, now - STALE))
		throw new CharacterError(429, 'Your last request is still being written.');
	if (user.role !== 'gm' && count('user_id = ? AND at > ?', user.id, now - 864e5) >= PLAYER_DAILY)
		throw new CharacterError(429, `That is ${PLAYER_DAILY} in a day. Try again tomorrow.`);
	if (spending(db, now).month >= aiSettings(db).monthlyLimit)
		throw new CharacterError(
			429,
			user.role === 'gm'
				? "This month's limit for AI writing is used up. You can raise it on the AI page."
				: "This month's AI writing is used up. The GM can raise the limit."
		);
	const { lastInsertRowid } = db
		.prepare(
			"INSERT INTO ai_calls (user_id, purpose, at, outcome, cost) VALUES (?, ?, ?, 'running', ?)"
		)
		.run(user.id, purpose, now, HOLD);
	return Number(lastInsertRowid);
}

function finish(db: Db, id: number, outcome: string, message?: BetaMessage, guess = 0): void {
	const u = message?.usage;
	const input = u
		? u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
		: 0;
	db.prepare(
		'UPDATE ai_calls SET outcome = ?, input_tokens = ?, output_tokens = ?, cost = ? WHERE id = ?'
	).run(outcome, input, u?.output_tokens ?? 0, u ? costOf(u, message.model) : guess, id);
}

// ---- asking -------------------------------------------------------------------

export type Send = (params: MessageCreateParamsNonStreaming) => Promise<BetaMessage>;

let client: Anthropic | undefined;
const api = () => (client ??= new Anthropic({ apiKey: config.anthropicKey }));

/** The page waits for the answer, so it has to come before the host gives up on the page. */
const PATIENCE = 55_000;
const send: Send = (params) =>
	api().beta.messages.create(params, { maxRetries: 1, signal: AbortSignal.timeout(PATIENCE) });

export interface Question<T extends z.ZodType> {
	purpose: 'flavor' | 'idea';
	/** The same for every request of its kind, and so cached: nothing about one character. */
	system: string[];
	prompt: string;
	schema: T;
	/** Applied to the answer before it is checked. */
	tidy?: (answer: unknown) => unknown;
}

export async function ask<T extends z.ZodType>(
	db: Db,
	user: SessionUser,
	q: Question<T>,
	via: Send = send
): Promise<z.infer<T>> {
	if (via === send && !config.anthropicKey)
		throw new CharacterError(503, 'AI writing is not set up on this site.');
	const id = begin(db, user, q.purpose, Date.now());
	let message: BetaMessage;
	try {
		message = await via({
			model: MODEL,
			max_tokens: 6000,
			system: q.system.map((text): BetaTextBlockParam => ({
				type: 'text',
				text,
				cache_control: { type: 'ephemeral' }
			})),
			messages: [{ role: 'user', content: q.prompt }],
			output_config: { effort: 'low', format: betaZodOutputFormat(q.schema) },
			// A grim setting can trip a safety check; another model then answers in the same request.
			betas: ['server-side-fallback-2026-07-01'],
			fallbacks: 'default'
		});
	} catch (err) {
		// One turned away costs nothing; one that got no answer may have been written and billed.
		const refused = err instanceof Anthropic.APIError && err.status !== undefined;
		finish(db, id, 'failed', undefined, refused ? 0 : UNANSWERED);
		console.error(`AI ${q.purpose} failed: ${reason(err)}`);
		throw new CharacterError(503, trouble(err, user));
	}
	if (message.stop_reason !== 'end_turn') {
		finish(db, id, message.stop_reason ?? 'stopped', message);
		throw new CharacterError(
			503,
			message.stop_reason === 'refusal'
				? 'Claude declined to write this one. Reword the request, or write it by hand.'
				: 'The answer was cut short. Try again.'
		);
	}
	// After a fallback the text before it may be unfinished, so the last block is the answer.
	const text = message.content.findLast((b) => b.type === 'text')?.text ?? '';
	const said = asJson(text);
	const answer = q.schema.safeParse(q.tidy ? q.tidy(said) : said);
	finish(db, id, answer.success ? 'done' : 'unreadable', message);
	if (!answer.success) throw new CharacterError(503, 'The answer could not be read. Try again.');
	return answer.data;
}

function asJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

const reason = (err: unknown) => (err instanceof Error ? `${err.name}: ${err.message}` : 'unknown');

/** The GM can act on the cause; a player can only wait or say so. */
function trouble(err: unknown, user: SessionUser): string {
	if (
		err instanceof Anthropic.RateLimitError ||
		err instanceof Anthropic.InternalServerError ||
		err instanceof Anthropic.APIConnectionError ||
		err instanceof Anthropic.APIUserAbortError
	)
		return 'Claude is busy or did not answer in time. Try again in a minute.';
	if (user.role !== 'gm') return 'AI writing is not working at the moment. Tell the GM.';
	if (err instanceof Anthropic.AuthenticationError)
		return 'Anthropic did not accept the API key. Check the ANTHROPIC_API_KEY secret on fly.io.';
	return `Claude could not be asked. ${reason(err)}`;
}

/** Whether the key works: a request that costs nothing. Resolves to what is wrong, if anything. */
export async function checkKey(user: SessionUser): Promise<string | undefined> {
	gmOnly(user);
	if (!config.anthropicKey) return 'There is no API key yet.';
	try {
		await api().models.retrieve(MODEL, {}, { maxRetries: 0, timeout: 15_000 });
		return undefined;
	} catch (err) {
		return trouble(err, user);
	}
}
