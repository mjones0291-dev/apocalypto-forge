import { json } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { writeFlavor } from '#lib/server/flavor.ts';
import type { RequestHandler } from './$types';

/** Write words for this character, for the user to read, change and save. Nothing is kept here. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals.user);
	const body = (await request.json().catch(() => null)) as { wish?: unknown } | null;
	const wish = typeof body?.wish === 'string' ? body.wish : '';
	try {
		return json(await writeFlavor(getDb(), user, params.id, wish));
	} catch (err) {
		if (err instanceof CharacterError)
			return json({ message: err.message }, { status: err.status });
		throw err;
	}
};
