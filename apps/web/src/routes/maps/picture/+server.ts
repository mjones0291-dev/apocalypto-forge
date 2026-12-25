import { json } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { startPicture } from '#lib/server/pictures.ts';
import type { RequestHandler } from './$types';

/** A new picture, `{ w, h, px }`; the answer has its id, for its tiles to be sent to. */
export const POST: RequestHandler = async ({ locals, request }) => {
	const user = requireUser(locals.user, 'gm');
	try {
		return json(startPicture(getDb(), user, await request.json().catch(() => null)));
	} catch (err) {
		if (!(err instanceof CharacterError)) throw err;
		return json({ message: err.message }, { status: err.status });
	}
};
