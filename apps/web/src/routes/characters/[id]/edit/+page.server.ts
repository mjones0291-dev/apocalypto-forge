import { error } from '@sveltejs/kit';
import { getDb, requireUser } from '#lib/server/app.ts';
import { canEdit, getCharacter, settledDoc } from '#lib/server/characters.ts';
import { orError } from '#lib/server/respond.ts';
import { veteran } from '#lib/server/veterans.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	const c = orError(() => getCharacter(db, user, params.id));
	if (!canEdit(user, c)) error(403, 'Only the owner and the GM can change this character.');
	if (c.doc.build.mode === 'sheet' && user.role !== 'gm')
		error(403, 'Only the GM changes an NPC or a monster.');
	return {
		id: c.id,
		version: c.version,
		status: c.status,
		doc: c.doc,
		settled: settledDoc(db, c),
		suggested: veteran(c.veteran)?.suggested ?? [],
		veteran: c.veteran !== null,
		gm: user.role === 'gm'
	};
};
