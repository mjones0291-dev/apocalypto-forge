import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { addMap, blankFrom, listMaps } from '#lib/server/maps.ts';
import { act } from '#lib/server/respond.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const user = requireUser(locals.user, 'gm');
	return { maps: listMaps(getDb(), user) };
};

export const actions: Actions = {
	create: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		const text = (k: string) => String(form.get(k) ?? '');
		return act(() => {
			const map = blankFrom(text('name'), Number(text('w')), Number(text('h')), text('unit'));
			return resolve('/maps/[id]', { id: addMap(getDb(), user, map) });
		});
	}
};
