import { json } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { liveFight } from '#lib/server/live.ts';
import { orError } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

/** The fight as it stands for this player, or 204 when that is what `seen` stands for. */
export const GET: RequestHandler = ({ locals, url }) => {
	const user = requireUser(locals.user);
	const of = url.searchParams.get('of') ?? undefined;
	const live = orError(() => liveFight(getDb(), user, of));
	const headers = { 'Cache-Control': 'private, no-store' };
	if (live.key === url.searchParams.get('seen'))
		return new Response(null, { status: 204, headers });
	return json(live, { headers });
};
