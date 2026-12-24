import { json } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { addMap } from '#lib/server/maps.ts';
import type { RequestHandler } from './$types';

/** Save a fight's map as a new one of the GM's: the answer has its id. */
export const PUT: RequestHandler = async ({ locals, request }) => {
	const user = requireUser(locals.user, 'gm');
	try {
		return json({ id: addMap(getDb(), user, await request.json().catch(() => null)) });
	} catch (err) {
		if (!(err instanceof CharacterError)) throw err;
		return json({ message: err.message }, { status: err.status });
	}
};
