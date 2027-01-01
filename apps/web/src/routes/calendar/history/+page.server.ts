import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import { clearHistory, history } from '#lib/server/history.ts';
import { historyActions } from '#lib/server/history-form.ts';
import { act } from '#lib/server/respond.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const user = requireUser(locals.user, 'gm');
	return { steps: history(getDb(), user) };
};

const here = () => resolve('/calendar/history');
export const actions: Actions = {
	...historyActions(here),
	clear: async ({ locals }) => {
		const user = requireUser(locals.user, 'gm');
		return act(() => {
			clearHistory(getDb(), user);
			return here();
		});
	}
};
