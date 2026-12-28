import { json } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { saveVehicle } from '#lib/server/vehicles.ts';
import type { RequestHandler } from './$types';

/** Save from the editor: `{ base, doc }`, where base is the version the edit started from. */
export const PUT: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals.user);
	const body = (await request.json().catch(() => null)) as { base?: unknown; doc?: unknown } | null;
	if (typeof body?.base !== 'number') return json({ message: 'Nothing to save.' }, { status: 400 });
	try {
		return json(saveVehicle(getDb(), user, params.id, body.base, body.doc));
	} catch (err) {
		if (err instanceof CharacterError)
			return json({ message: err.message }, { status: err.status });
		throw err;
	}
};
