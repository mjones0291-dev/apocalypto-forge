import { getDb, requireUser } from '#lib/server/app.ts';
import { listCharacters } from '#lib/server/characters.ts';
import { getGroup } from '#lib/server/groups.ts';
import { orError } from '#lib/server/respond.ts';
import { importCommand } from '#lib/server/roll20.ts';
import type { RequestHandler } from './$types';

/** Everyone in the group, once each: eight raiders are one journal character and eight tokens. */
export const GET: RequestHandler = ({ locals, params }) => {
	const user = requireUser(locals.user, 'gm');
	const db = getDb();
	const { members } = orError(() => getGroup(db, user, params.id));
	const all = listCharacters(db, user);
	return importCommand(all.filter((c) => members.some((m) => m.characterId === c.id)));
};
