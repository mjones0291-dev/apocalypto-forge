import { getDb, requireUser } from '#lib/server/app.ts';
import { liveFight } from '#lib/server/live.ts';
import { orError } from '#lib/server/respond.ts';
import type { PageServerLoad } from './$types';

/** `?of=` is for the GM, to see what players see of one fight. */
export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireUser(locals.user);
	const of = url.searchParams.get('of') ?? undefined;
	return { live: orError(() => liveFight(getDb(), user, of)), of };
};
