import { json } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { saveMap } from '#lib/server/maps.ts';
import type { RequestHandler } from './$types';

/** Save the map: `{ base, map }`, where base is the revision it was made from. */
export const PUT: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals.user, 'gm');
	const body = (await request.json().catch(() => null)) as { base?: unknown; map?: unknown } | null;
	try {
		return json({ revision: saveMap(getDb(), user, params.id, body?.base, body?.map) });
	} catch (err) {
		if (!(err instanceof CharacterError)) throw err;
		return json({ message: err.message }, { status: err.status });
	}
};
