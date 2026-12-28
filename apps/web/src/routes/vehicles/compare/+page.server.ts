import { getDb, requireUser } from '#lib/server/app.ts';
import { orError } from '#lib/server/respond.ts';
import { compareSeen, listVehicles } from '#lib/server/vehicles.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	const a = url.searchParams.get('a') ?? '';
	const b = url.searchParams.get('b') ?? '';
	return {
		a,
		b,
		vehicles: listVehicles(db, user).map((v) => ({
			id: v.id,
			name: v.name,
			ownerName: v.ownerName
		})),
		comparison: a && b && a !== b ? orError(() => compareSeen(db, user, a, b)) : undefined
	};
};
