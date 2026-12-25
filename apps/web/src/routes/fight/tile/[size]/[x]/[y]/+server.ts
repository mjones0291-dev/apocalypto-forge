import { maskKey } from '@sw-char/engine';
import { getDb, requireUser } from '#lib/server/app.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { mapShownTo } from '#lib/server/live.ts';
import { seenTile } from '#lib/server/pictures.ts';
import { asTile, tileAt } from '#lib/server/tiles.ts';
import type { RequestHandler } from './$types';

/**
 * A part of the picture under the fight's map, as players may see it now. `key` says which picture
 * and what was hidden on it when the page asked; it chooses nothing, and only tells whether the
 * answer may be kept under this address. `of` is the GM's preview.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const user = requireUser(locals.user);
	try {
		const map = mapShownTo(getDb(), user, url.searchParams.get('of') ?? undefined);
		if (!map) return new Response('No map is shown.', { status: 404 });
		const { data, mask } = await seenTile(map, ...tileAt(params));
		const key = `${map.picture!.id}.${maskKey(mask)}`;
		return asTile(data, url.searchParams.get('key') === key);
	} catch (err) {
		if (!(err instanceof CharacterError)) throw err;
		return new Response(err.message, { status: err.status });
	}
};
