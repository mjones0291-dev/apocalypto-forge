import { getDb, requireUser } from '#lib/server/app.ts';
import { getCharacter } from '#lib/server/characters.ts';
import { orError } from '#lib/server/respond.ts';
import { importCommand } from '#lib/server/roll20.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) => {
	const user = requireUser(locals.user, 'gm');
	return importCommand([orError(() => getCharacter(getDb(), user, params.id))]);
};
