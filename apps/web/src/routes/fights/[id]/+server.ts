import { json } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { actInFight } from '#lib/server/fights.ts';
import type { RequestHandler } from './$types';

/** Do one thing in the fight: `{ base, ask }`, where base is the revision the GM was looking at. */
export const PUT: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals.user, 'gm');
	const body = (await request.json().catch(() => null)) as { base?: unknown; ask?: unknown } | null;
	try {
		return json(actInFight(getDb(), user, params.id, body?.base, body?.ask));
	} catch (err) {
		if (err instanceof CharacterError)
			return json({ message: err.message }, { status: err.status });
		throw err;
	}
};
