import { getDb, requireUser } from '#lib/server/app.ts';
import { orError } from '#lib/server/respond.ts';
import { vehicleSheet } from '#lib/server/vehicles.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user);
	return { sheet: orError(() => vehicleSheet(getDb(), user, params.id)) };
};
