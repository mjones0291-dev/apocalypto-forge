import { requireUser } from '#lib/server/app.ts';
import { importScript } from '#lib/server/roll20.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireUser(locals.user, 'gm');
	return { script: importScript };
};
