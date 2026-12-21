import { json } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError, saveCharacter } from '#lib/server/characters.ts';
import type { RequestHandler } from './$types';

/** Save from the builder: `{ base, doc }`, where base is the version the edit started from. */
export const PUT: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals.user);
	const body = (await request.json().catch(() => null)) as { base?: unknown; doc?: unknown } | null;
	if (typeof body?.base !== 'number') return json({ message: 'Nothing to save.' }, { status: 400 });
	try {
		const c = saveCharacter(getDb(), user, params.id, body.base, body.doc);
		return json({ version: c.version, status: c.status });
	} catch (err) {
		if (err instanceof CharacterError)
			return json({ message: err.message }, { status: err.status });
		throw err;
	}
};
