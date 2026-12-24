import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { addMap, deleteMap, getMap } from '#lib/server/maps.ts';
import { act, orError } from '#lib/server/respond.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user, 'gm');
	return { saved: orError(() => getMap(getDb(), user, params.id)) };
};

export const actions: Actions = {
	copy: ({ locals, params }) => {
		const user = requireUser(locals.user, 'gm');
		return act(() => {
			const { map } = getMap(getDb(), user, params.id);
			const id = addMap(getDb(), user, { ...map, name: `Copy of ${map.name}`.slice(0, 120) });
			return resolve('/maps/[id]', { id });
		});
	},
	remove: ({ locals, params }) => {
		const user = requireUser(locals.user, 'gm');
		return act(() => {
			deleteMap(getDb(), user, params.id);
			return resolve('/maps');
		});
	}
};
