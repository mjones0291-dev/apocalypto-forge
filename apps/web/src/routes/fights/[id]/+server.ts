import { json } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { actInFight, fightSince, getFight, MovedOn } from '#lib/server/fights.ts';
import { orError } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

/** The fight, or 204 when `seen` is still how it stands: players may have acted. */
export const GET: RequestHandler = ({ locals, params, url }) => {
	const user = requireUser(locals.user, 'gm');
	const seen = Number(url.searchParams.get('seen') ?? NaN);
	const view = orError(() => fightSince(getDb(), user, params.id, seen));
	const headers = { 'Cache-Control': 'private, no-store' };
	return view ? json(view, { headers }) : new Response(null, { status: 204, headers });
};

/**
 * Do one thing in the fight: `{ base, last, ask }`, where base is the revision the GM was looking at
 * and last the last step in it. When only players have acted since, the answer has the fight as it
 * is now, to ask again.
 */
export const PUT: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals.user, 'gm');
	const body = (await request.json().catch(() => null)) as {
		base?: unknown;
		last?: unknown;
		ask?: unknown;
	} | null;
	try {
		return json(actInFight(getDb(), user, params.id, body?.base, body?.ask, body?.last));
	} catch (err) {
		if (err instanceof MovedOn && err.again)
			return json(
				{ message: err.message, now: getFight(getDb(), user, params.id) },
				{ status: err.status }
			);
		if (err instanceof CharacterError)
			return json({ message: err.message }, { status: err.status });
		throw err;
	}
};
