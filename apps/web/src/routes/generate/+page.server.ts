import { evaluate, isPerson, statBlock } from '@sw-char/engine';
import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { aiOffered } from '#lib/server/ai.ts';
import { getDb, requireUser } from '#lib/server/app.ts';
import { listUsers } from '#lib/server/auth.ts';
import { createCharacter } from '#lib/server/characters.ts';
import { archetypesFor, make, nextSeed, readRequest } from '#lib/server/generator.ts';
import { fromIdea, MAX_IDEA } from '#lib/server/idea.ts';
import { act, orError } from '#lib/server/respond.ts';
import { rules } from '#lib/server/ruleset.ts';
import type { Actions, PageServerLoad } from './$types';

/** The sentence the character was made from, if one was. */
const ideaIn = (query: URLSearchParams) =>
	(query.get('idea') ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_IDEA);

/** The address says it all: the archetype, what was asked for, and the seed. */
export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireUser(locals.user);
	const query = new URLSearchParams(url.searchParams);
	const keep = query.getAll('keep');
	if (query.has('roll') || !query.get('seed')?.trim()) {
		query.set('seed', nextSeed(query.get('seed') ?? '', keep));
		query.delete('roll');
		redirect(303, `${resolve('/generate')}?${query}`);
	}
	const r = orError(() => readRequest(query, user.role));
	const { doc } = make(r);
	const { archetype, ...asked } = r;
	return {
		archetypes: archetypesFor(user.role).map((a) => ({
			id: a.id,
			name: a.name,
			group: a.group,
			person: isPerson(a)
		})),
		request: {
			...asked,
			keep,
			archetype: archetype.id,
			summary: archetype.summary,
			person: isPerson(archetype),
			named: !!archetype.names
		},
		ai: aiOffered(getDb(), user),
		idea: ideaIn(query),
		name: doc.name,
		concept: doc.concept,
		block: statBlock(doc, evaluate(doc, rules), rules),
		background: doc.background && rules.name('background', doc.background),
		query: query.toString(),
		players:
			user.role === 'gm' && r.kind === 'pc'
				? listUsers(getDb()).map((u) => ({ id: u.id, name: u.displayName }))
				: []
	};
};

export const actions: Actions = {
	/** A sentence into choices for the generator, and the closest of the characters it rolls. */
	idea: async ({ locals, request }) => {
		const user = requireUser(locals.user);
		const form = await request.formData();
		const field = (name: string) => String(form.get(name) ?? '');
		return act(async () => {
			const query = await fromIdea(getDb(), user, field('idea'), { kind: field('kind') });
			return `${resolve('/generate')}?${query}`;
		});
	},
	/** Make the character again from its seed, and put it on the roster. */
	save: async ({ locals, url, request }) => {
		const user = requireUser(locals.user);
		if (!url.searchParams.get('seed')?.trim()) error(400, 'There is no character to save.');
		const owner = String((await request.formData()).get('owner') ?? '');
		return act(() => {
			const { doc } = make(readRequest(url.searchParams, user.role));
			const idea = ideaIn(url.searchParams);
			if (idea) doc.concept = [idea, doc.concept].filter(Boolean).join('\n');
			const id = createCharacter(getDb(), user, doc, owner ? { ownerId: owner } : {});
			return resolve('/characters/[id]', { id });
		});
	}
};
