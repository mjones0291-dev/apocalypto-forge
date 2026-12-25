import { json } from '@sveltejs/kit';
import { requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { addTile, wholeTile } from '#lib/server/pictures.ts';
import { asTile, tileAt } from '#lib/server/tiles.ts';
import type { RequestHandler } from './$types';

/** A tile as it is, hidden squares and all: for the GM only. It never changes. */
export const GET: RequestHandler = ({ locals, params }) => {
	const user = requireUser(locals.user, 'gm');
	try {
		return asTile(wholeTile(user, params.id, ...tileAt(params)), true);
	} catch (err) {
		if (!(err instanceof CharacterError)) throw err;
		return new Response(err.message, { status: err.status });
	}
};

export const PUT: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals.user, 'gm');
	try {
		const data = new Uint8Array(await request.arrayBuffer());
		await addTile(user, params.id, ...tileAt(params), data);
		return json({ ok: true });
	} catch (err) {
		if (!(err instanceof CharacterError)) throw err;
		return json({ message: err.message }, { status: err.status });
	}
};
