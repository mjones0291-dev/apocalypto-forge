import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { listUsers, type SessionUser } from '#lib/server/auth.ts';
import type { Db } from '#lib/server/db.ts';
import { act, orError } from '#lib/server/respond.ts';
import {
	allowInVehicle,
	answerAreas,
	approveVehicle,
	assignVehicle,
	copyVehicle,
	removeVehicle,
	reopenVehicle,
	restoreVehicle,
	saveGmNotes,
	seenVehicle,
	shareVehicle,
	submitVehicle,
	withdrawVehicle
} from '#lib/server/vehicles.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	return {
		vehicle: orError(() => seenVehicle(db, user, params.id)),
		players: user.role === 'gm' ? listUsers(db).map((u) => ({ id: u.id, name: u.displayName })) : []
	};
};

type Work = (db: Db, user: SessionUser, id: string, form: FormData) => string | void;

/** An action on this vehicle: do it, then show the vehicle again (or the page it names). */
const action = (work: Work) => async (event: RequestEvent) => {
	const user = requireUser(event.locals.user);
	const { id } = event.params;
	const form = await event.request.formData();
	return act(() => work(getDb(), user, id, form) ?? resolve('/vehicles/[id]', { id }));
};
const field = (form: FormData, name: string) => String(form.get(name) ?? '');

export const actions: Actions = {
	submit: action(submitVehicle),
	withdraw: action(withdrawVehicle),
	approve: action(approveVehicle),
	reopen: action(reopenVehicle),
	allow: action((db, user, id, f) =>
		allowInVehicle(db, user, id, field(f, 'ref'), field(f, 'reason'))
	),
	areas: action((db, user, id, f) => answerAreas(db, user, id, field(f, 'agree') === 'yes')),
	share: action((db, user, id, f) =>
		shareVehicle(db, user, id, field(f, 'visibility') === 'party' ? 'party' : 'owner')
	),
	gmnotes: action((db, user, id, f) => saveGmNotes(db, user, id, field(f, 'notes'))),
	assign: action((db, user, id, f) => assignVehicle(db, user, id, field(f, 'owner'))),
	restore: action((db, user, id, f) => restoreVehicle(db, user, id, Number(field(f, 'version')))),
	copy: action((db, user, id) => resolve('/vehicles/[id]', { id: copyVehicle(db, user, id) })),
	remove: action((db, user, id) => {
		removeVehicle(db, user, id);
		return resolve('/vehicles');
	})
};
