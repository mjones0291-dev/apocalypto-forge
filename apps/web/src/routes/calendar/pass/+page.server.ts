import { redirect, fail } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import type { SessionUser } from '#lib/server/auth.ts';
import { CharacterError } from '#lib/server/characters.ts';
import { readAmendment } from '#lib/server/community-form.ts';
import type { Db } from '#lib/server/db.ts';
import { readPassage } from '#lib/server/passage-form.ts';
import {
	acceptPassage,
	amendDue,
	amendPassage,
	dropPassage,
	getPassage,
	pickDue,
	refreshPassage,
	rerollHealing
} from '#lib/server/passage.ts';
import { act } from '#lib/server/respond.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** What falls due as time passes, waiting for the GM. */
export const load: PageServerLoad = ({ locals }) => {
	const user = requireUser(locals.user, 'gm');
	const passage = getPassage(getDb(), user);
	if (!passage) redirect(303, resolve('/calendar'));
	return 'list' in passage ? { list: passage.list } : { stale: passage.stale, to: passage.to };
};

const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
type Work = (db: Db, user: SessionUser, form: FormData) => void;
/** The page stays where it is, and says why when something is refused. */
const here = (work: Work) => async (event: RequestEvent) => {
	const user = requireUser(event.locals.user, 'gm');
	const form = await event.request.formData();
	try {
		work(getDb(), user, form);
		return { message: '' };
	} catch (err) {
		if (err instanceof CharacterError) return fail(err.status, { message: err.message });
		throw err;
	}
};
/** Done with the list: back to the calendar. */
const away = (work: Work) => async (event: RequestEvent) => {
	const user = requireUser(event.locals.user, 'gm');
	const form = await event.request.formData();
	return act(() => {
		work(getDb(), user, form);
		return resolve('/calendar');
	});
};

export const actions: Actions = {
	amend: here((db, user, f) => amendPassage(db, user, readPassage(f))),
	reroll: here((db, user, f) => {
		const [id = '', at = ''] = field(f, 'again').split(' ');
		rerollHealing(db, user, id, Number(at));
	}),
	due: here((db, user, f) =>
		amendDue(db, user, field(f, 'sheet'), field(f, 'key'), (was) => readAmendment(f, was))
	),
	pick: here((db, user, f) =>
		pickDue(db, user, field(f, 'sheet'), field(f, 'key') || undefined, field(f, 'on') === 'yes')
	),
	refresh: here((db, user) => refreshPassage(db, user)),
	accept: away((db, user, f) => acceptPassage(db, user, field(f, 'seen'))),
	drop: away((db, user) => dropPassage(db, user))
};
