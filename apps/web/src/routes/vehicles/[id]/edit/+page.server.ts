import { getDb, requireUser } from '#lib/server/app.ts';
import { orError } from '#lib/server/respond.ts';
import { editableVehicle } from '#lib/server/vehicles.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user);
	const v = orError(() => editableVehicle(getDb(), user, params.id));
	return {
		id: v.id,
		version: v.version,
		status: v.status,
		doc: v.doc,
		gm: user.role === 'gm',
		gmOwned: v.gmOwned
	};
};
