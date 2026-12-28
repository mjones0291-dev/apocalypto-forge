import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { act } from '#lib/server/respond.ts';
import { listRemovedVehicles, listVehicles, unremoveVehicle } from '#lib/server/vehicles.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	return {
		vehicles: listVehicles(db, user),
		removed: user.role === 'gm' ? listRemovedVehicles(db, user) : []
	};
};

export const actions: Actions = {
	unremove: async ({ locals, request }) => {
		const user = requireUser(locals.user, 'gm');
		const id = String((await request.formData()).get('id') ?? '');
		return act(() => {
			unremoveVehicle(getDb(), user, id);
			return resolve('/vehicles');
		});
	}
};
