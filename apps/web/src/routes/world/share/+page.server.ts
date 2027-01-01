import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { act, orError } from '#lib/server/respond.ts';
import { branchOf, listWorld, shareEntries } from '#lib/server/world.ts';
import type { Actions, PageServerLoad } from './$types';

/** `?in=` keeps to one entry and all that lies in it. Without it, the whole world is listed. */
export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireUser(locals.user, 'gm');
	const db = getDb();
	const top = url.searchParams.get('in');
	const entries = top ? orError(() => branchOf(db, user, top)) : listWorld(db, user);
	return {
		top: top ? { id: entries[0]!.id, name: entries[0]!.name } : undefined,
		entries: entries.map((e) => ({
			id: e.id,
			kind: e.kind,
			name: e.name,
			type: e.type,
			shared: e.shared,
			/** There is something for players to read, so sharing it tells them more than a name. */
			told: Boolean(e.description),
			...(e.parentId ? { parentId: e.parentId } : {})
		}))
	};
};

export const actions: Actions = {
	default: async ({ locals, request, url }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		const all = (name: string) => form.getAll(name).map(String);
		const ticked = new Set(all('share'));
		const were = new Set(all('were'));
		const top = url.searchParams.get('in');
		return act(() => {
			// Only what was changed on the page, so that it undoes nothing done in another window since.
			const changes = all('listed').flatMap((id) =>
				ticked.has(id) === were.has(id) ? [] : [{ id, on: ticked.has(id) }]
			);
			shareEntries(getDb(), user, changes);
			return top ? resolve('/world/[id]', { id: top }) : resolve('/world');
		});
	}
};
