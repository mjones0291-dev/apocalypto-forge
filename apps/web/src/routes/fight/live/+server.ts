import { json } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { liveFight, playInFight, Stale } from '#lib/server/live.ts';
import { orError } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

/** The fight as it stands for this player, or 204 when that is what `seen` stands for. */
export const GET: RequestHandler = ({ locals, url }) => {
	const user = requireUser(locals.user);
	const of = url.searchParams.get('of') ?? undefined;
	const as = url.searchParams.get('as') ?? undefined;
	const live = orError(() => liveFight(getDb(), user, of, as));
	const headers = { 'Cache-Control': 'private, no-store' };
	if (live.key === url.searchParams.get('seen'))
		return new Response(null, { status: 204, headers });
	return json(live, { headers });
};

/** Act with a character of one's own: `{ id, stamp, ask }`. The answer is the fight as it is then. */
export const PUT: RequestHandler = async ({ locals, request }) => {
	const user = requireUser(locals.user);
	const body = (await request.json().catch(() => null)) as {
		id?: unknown;
		stamp?: unknown;
		ask?: unknown;
	} | null;
	try {
		return json(playInFight(getDb(), user, body?.id, body?.stamp, body?.ask));
	} catch (err) {
		if (!(err instanceof CharacterError)) throw err;
		const live = err instanceof Stale ? { live: liveFight(getDb(), user) } : {};
		return json({ message: err.message, ...live }, { status: err.status });
	}
};
