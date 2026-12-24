import { getDb, requireUser } from '#lib/server/app.ts';
import { liveFight, watchersOf } from '#lib/server/live.ts';
import { orError } from '#lib/server/respond.ts';
import type { PageServerLoad } from './$types';

/** `?of=` is for the GM, to see one fight as the player `as` sees it, or the first in it. */
export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireUser(locals.user);
	const of = url.searchParams.get('of') ?? undefined;
	return orError(() => {
		const db = getDb();
		const watchers = of ? watchersOf(db, user, of) : [];
		const wanted = url.searchParams.get('as');
		const as = (watchers.find((w) => w.id === wanted) ?? watchers[0])?.id;
		return { live: liveFight(db, user, of, as), of, as, watchers };
	});
};
