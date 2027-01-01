import type { Actions, RequestEvent } from '@sveltejs/kit';
import { getDb, requireUser } from './app.ts';
import { redoStep, undoStep } from './history.ts';
import { act } from './respond.ts';

/** Undo and do again, wherever they stand. `back` is the page it is done from. */
export function historyActions(back: (event: RequestEvent) => string) {
	const action = (work: typeof undoStep) => async (event: RequestEvent) => {
		const user = requireUser(event.locals.user, 'gm');
		const form = await event.request.formData();
		return act(() => {
			work(getDb(), user, Number(form.get('id')));
			return back(event);
		});
	};
	return { undo: action(undoStep), redo: action(redoStep) } satisfies Actions;
}
