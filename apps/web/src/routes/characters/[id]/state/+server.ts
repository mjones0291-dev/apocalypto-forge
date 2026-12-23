import { json } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { changeCondition } from '#lib/server/play.ts';
import type { RequestHandler } from './$types';

/** Change how the character stands: `{ patch }`. It answers with the whole state. */
export const PUT: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals.user);
	const body = (await request.json().catch(() => null)) as { patch?: unknown } | null;
	try {
		return json({ state: changeCondition(getDb(), user, params.id, body?.patch) });
	} catch (err) {
		if (err instanceof CharacterError)
			return json({ message: err.message }, { status: err.status });
		throw err;
	}
};
