import { compactStatBlock, evaluate } from '@sw-char/engine';
import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { makeSquad, nextSeed, readSquad, squadName, squads } from '#lib/server/generator.ts';
import { createSquad } from '#lib/server/groups.ts';
import { act, orError } from '#lib/server/respond.ts';
import { rules } from '#lib/server/ruleset.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	requireUser(locals.user, 'gm');
	const query = new URLSearchParams(url.searchParams);
	if (query.has('roll') || !query.get('seed')?.trim()) {
		query.set('seed', nextSeed('', []));
		query.delete('roll');
		redirect(303, `${resolve('/generate/squad')}?${query}`);
	}
	const r = orError(() => readSquad(query));
	const members = makeSquad(r);
	return {
		squads: squads.map((s) => ({ id: s.id, name: s.name })),
		request: { squad: r.squad.id, summary: r.squad.summary, seed: r.seed, more: r.more },
		name: squadName(r, members),
		members: members.map((m) => ({
			name: m.doc.name,
			count: m.count,
			concept: m.doc.concept,
			block: compactStatBlock(m.doc, evaluate(m.doc, rules), rules)
		})),
		query: query.toString()
	};
};

export const actions: Actions = {
	/** Put one sheet of each kind on the roster, and a group that says how many there are. */
	save: ({ locals, url }) => {
		const user = requireUser(locals.user, 'gm');
		if (!url.searchParams.get('seed')?.trim()) error(400, 'There is no squad to save.');
		return act(() => {
			const r = readSquad(url.searchParams);
			const members = makeSquad(r);
			const id = createSquad(getDb(), user, squadName(r, members), members);
			return resolve('/groups/[id]', { id });
		});
	}
};
