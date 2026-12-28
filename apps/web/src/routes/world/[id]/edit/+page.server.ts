import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { act, orError } from '#lib/server/respond.ts';
import { getEntry, listWorld, saveEntry } from '#lib/server/world.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user, 'gm');
	const db = getDb();
	const entry = orError(() => getEntry(db, user, params.id));
	return {
		entry,
		// Its own kind only. Going round in a circle is refused on saving.
		parents: listWorld(db, user)
			.filter((e) => e.kind === entry.kind && e.id !== entry.id)
			.map((e) => ({ id: e.id, name: e.name }))
	};
};

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		const field = (name: string) => String(form.get(name) ?? '');
		const all = (name: string) => form.getAll(name).map(String);
		const labels = all('label');
		const values = all('value');
		const shown = all('shown');
		return act(() => {
			const db = getDb();
			saveEntry(db, user, params.id, Number(field('revision')), {
				kind: getEntry(db, user, params.id).kind,
				type: field('type'),
				...(field('parent') ? { parentId: field('parent') } : {}),
				name: field('name'),
				description: field('description'),
				gmNotes: field('gmNotes'),
				// A row left wholly empty is no figure.
				facts: labels.flatMap((label, i) => {
					const value = values[i] ?? '';
					return label.trim() || value.trim() ? [{ label, value, shared: shown[i] === 'yes' }] : [];
				})
			});
			return resolve('/world/[id]', { id: params.id });
		});
	}
};
