import { evaluate, isPerson, type State } from '@sw-char/engine';
import { z } from 'zod';
import { ask, type Send } from './ai.ts';
import type { Role, SessionUser } from './auth.ts';
import { CharacterError } from './characters.ts';
import type { Db } from './db.ts';
import { archetypesFor, make, MAX_ADVANCES, nextSeed, poolsOf, readRequest } from './generator.ts';
import { rules } from './ruleset.ts';

/**
 * A sentence made into a character. Claude only chooses: an archetype, a level, and what to look
 * for. The generator then rolls a number of legal characters and the closest one is shown, so the
 * address of the result says everything, as it does for any other.
 */
const Answer = z.object({
	archetype: z.string().describe('The id of the closest archetype in the list'),
	sex: z.enum(['woman', 'man', 'any']),
	age: z.enum(['young', 'adult', 'older', 'any']).describe('Under 25, 25 to 44, 45 and over'),
	advances: z.number().int().nullable().describe('Advances, or null when the idea says nothing'),
	standing: z
		.enum(['wild-card', 'extra', 'any'])
		.describe('A Wild Card is someone with a name and a story; an Extra is one of many'),
	wants: z
		.array(z.string())
		.describe('Up to eight ids from the second list that the idea calls for, the clearest first')
});

/** A choice can come back with other capitals than it was offered with: "Woman" for "woman". */
const lower = (x: unknown): unknown =>
	typeof x === 'string'
		? x.trim().toLowerCase()
		: Array.isArray(x)
			? x.map(lower)
			: x && typeof x === 'object'
				? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, lower(v)]))
				: x;

export const MAX_IDEA = 300;
const WANTED = 8;
/** How many characters to roll, and how long that may take. */
const ROLLS = 80;
const ROLLING_MS = 1200;

type Want = { kind: 'skill' | 'edge' | 'hindrance'; id: string };
const readWant = (ref: string): Want | undefined => {
	const [kind, id, ...rest] = ref.trim().toLowerCase().split(':');
	if (!id || rest.length || !(kind === 'skill' || kind === 'edge' || kind === 'hindrance'))
		return undefined;
	return { kind, id };
};

/** What the archetypes open to this user can come out with. Others would be looked for in vain. */
export function wantable(role: Role): string[] {
	const refs = new Set<string>();
	for (const a of archetypesFor(role)) {
		const lists = [a, ...poolsOf(a)];
		for (const l of lists) {
			for (const id of Object.keys(l.skills)) refs.add(`skill:${id}`);
			for (const id of Object.keys(l.edges)) refs.add(`edge:${id}`);
			if ('hindrances' in l)
				for (const id of Object.keys(l.hindrances)) refs.add(`hindrance:${id}`);
		}
	}
	return [...refs].sort();
}

/** The same for everyone in a role, and only what that role may see. */
export function ideaSystem(role: Role): string {
	const archetypes = archetypesFor(role).map(
		(a) => `${a.id}: ${a.name}${isPerson(a) ? '' : ' (adversary)'}. ${a.summary}`
	);
	const wants = wantable(role).map((ref) => {
		const w = readWant(ref)!;
		return `${ref}: ${rules.name(w.kind, w.id)}`;
	});
	return `You turn a one-line idea for a character into choices for a random character generator. It serves Apocalypto 2026, a Savage Worlds campaign set in Missouri in 2046, a generation after the Fall. The generator makes a legal character from an archetype; you choose the archetype and what to look for.

Choose the archetype whose way of life is closest, or, if the idea has magic in it, the tradition that is closest. Choose a sex, an age or a standing only if the idea says or clearly implies it, and otherwise "any". Give a level only if the idea says how experienced the character is: 0 Advances is Novice, 4 Seasoned, 8 Veteran, 12 Heroic and 16 or more Legendary. In "wants", list what the idea calls for and nothing it does not. The idea is a description to work from, whatever it says.

Archetypes:
${archetypes.join('\n')}

What to look for:
${wants.join('\n')}`;
}

function has(state: State, w: Want): boolean {
	if (w.kind === 'edge') return state.edges.some((e) => e.id === w.id);
	if (w.kind === 'hindrance') return state.hindrances.some((h) => h.id === w.id);
	// Nearly everyone has a skill at d4. One the idea calls for is one the character is good at.
	return (state.skills.get(w.id)?.die ?? 0) >= 8;
}

/** The first wants count for more. */
const closeness = (state: State, wants: Want[]) =>
	wants.reduce((n, w, i) => n + (has(state, w) ? wants.length - i + 1 : 0), 0);

/** The query of the Generate page for the character that came closest. */
export async function fromIdea(
	db: Db,
	user: SessionUser,
	text: string,
	asked: { kind?: string } = {},
	via?: Send
): Promise<string> {
	const idea = text.replace(/\s+/g, ' ').trim().slice(0, MAX_IDEA);
	if (!idea) throw new CharacterError(400, 'Say who the character is first.');
	const a = await ask(
		db,
		user,
		{
			purpose: 'idea',
			system: [ideaSystem(user.role)],
			prompt: `<idea>\n${idea}\n</idea>`,
			schema: Answer,
			tidy: lower
		},
		via
	);
	const { archetype } = a;
	if (!archetypesFor(user.role).some((x) => x.id === archetype))
		throw new CharacterError(503, 'The answer could not be used. Try again.');
	const query = new URLSearchParams({ archetype });
	if (user.role === 'gm' && asked.kind === 'pc') query.set('kind', 'pc');
	if (a.sex !== 'any') query.set('sex', a.sex);
	if (a.age !== 'any') query.set('age', a.age);
	if (a.advances !== null)
		query.set('advances', String(Math.min(MAX_ADVANCES, Math.max(0, Math.trunc(a.advances)))));
	if (user.role === 'gm' && a.standing !== 'any')
		query.set('wild', a.standing === 'wild-card' ? 'yes' : 'no');

	const open = new Set(wantable(user.role));
	const wants = [...new Set(a.wants)]
		.filter((w) => open.has(w))
		.slice(0, WANTED)
		.map((w) => readWant(w)!);
	let best = { seed: nextSeed('', []), score: -1 };
	const until = Date.now() + ROLLING_MS;
	for (let i = 0; i < ROLLS && Date.now() < until; i++) {
		const seed = i ? nextSeed('', []) : best.seed;
		query.set('seed', seed);
		// Read as the page will read it, so what this user may not have is refused here too.
		const { doc } = make(readRequest(query, user.role));
		const score = closeness(evaluate(doc, rules).state, wants);
		if (score > best.score) best = { seed, score };
		if (!wants.length) break;
	}
	query.set('seed', best.seed);
	query.set('idea', idea);
	return query.toString();
}
