import { resolve } from '$app/paths';
import type { EntryKind } from '#lib/world.ts';
import { getDb, requireUser } from '#lib/server/app.ts';
import { listSheets } from '#lib/server/communities.ts';
import { act } from '#lib/server/respond.ts';
import {
	createEntry,
	listRemovedEntries,
	listWorld,
	seenWorld,
	unremoveEntry
} from '#lib/server/world.ts';
import type { Actions, PageServerLoad } from './$types';

interface Listed {
	id: string;
	kind: EntryKind;
	type: string;
	name: string;
	parentId?: string;
	/** For the GM: whether players see it. */
	shared?: boolean;
}

/** `?q=` looks for words in all the reader may see; `?as=player` shows the GM what players get. */
export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	const gm = user.role === 'gm';
	const asPlayer = gm && url.searchParams.get('as') === 'player';
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	const has = (...texts: string[]) =>
		!q || texts.some((t) => t.toLowerCase().includes(q.toLowerCase()));

	const base = { gm, asPlayer, q, sheets: listSheets(db, user, asPlayer) };
	if (!gm || asPlayer) {
		const all = seenWorld(db);
		return {
			...base,
			any: all.length > 0,
			entries: all
				.filter((e) => has(e.name, e.type, e.description))
				.map((e): Listed => ({
					id: e.id,
					kind: e.kind,
					type: e.type,
					name: e.name,
					...(e.parentId ? { parentId: e.parentId } : {})
				})),
			removed: []
		};
	}
	const all = listWorld(db, user);
	return {
		...base,
		any: all.length > 0,
		entries: all
			.filter((e) =>
				has(e.name, e.type, e.description, e.gmNotes, ...e.facts.flatMap((f) => [f.label, f.value]))
			)
			.map((e): Listed => ({
				id: e.id,
				kind: e.kind,
				type: e.type,
				name: e.name,
				shared: e.shared,
				...(e.parentId ? { parentId: e.parentId } : {})
			})),
		removed: listRemovedEntries(db, user)
	};
};

export const actions: Actions = {
	create: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		return act(() => {
			const kind = form.get('kind') === 'organization' ? 'organization' : 'place';
			const id = createEntry(getDb(), user, { kind, name: String(form.get('name') ?? '') });
			return resolve('/world/[id]/edit', { id });
		});
	},
	restore: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const id = String((await request.formData()).get('id') ?? '');
		return act(() => {
			unremoveEntry(getDb(), user, id);
			return resolve('/world/[id]', { id });
		});
	}
};
