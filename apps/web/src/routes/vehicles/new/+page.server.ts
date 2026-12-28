import { fail } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { act } from '#lib/server/respond.ts';
import { rules } from '#lib/server/ruleset.ts';
import { copyVehicle, listVehicles, newVehicle } from '#lib/server/vehicles.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const user = requireUser(locals.user);
	return {
		locomotion: rules.all('locomotion').map((l) => ({ id: l.id, name: l.name })),
		vehicles: listVehicles(getDb(), user).map((v) => ({ id: v.id, name: v.name }))
	};
};

export const actions: Actions = {
	frame: async ({ locals, request }) => {
		const user = requireUser(locals.user);
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		if (!name) return fail(400, { message: 'Give the vehicle a name; it can change later.' });
		return act(() => {
			const size = Number(form.get('size'));
			const locomotion = String(form.get('locomotion') ?? '');
			const id = newVehicle(getDb(), user, { name, size, locomotion });
			return resolve('/vehicles/[id]/edit', { id });
		});
	},
	copy: async ({ locals, request }) => {
		const user = requireUser(locals.user);
		const form = await request.formData();
		const from = String(form.get('from') ?? '');
		const name = String(form.get('name') ?? '').slice(0, 120);
		return act(() =>
			resolve('/vehicles/[id]/edit', { id: copyVehicle(getDb(), user, from, name) })
		);
	}
};
