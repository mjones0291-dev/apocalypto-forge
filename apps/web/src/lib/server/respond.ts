import { error, fail, redirect } from '@sveltejs/kit';
import { CharacterError } from './characters.ts';

/** Load something for a page; a refusal becomes the matching error page. */
export function orError<T>(work: () => T): T {
	try {
		return work();
	} catch (err) {
		if (err instanceof CharacterError) error(err.status, err.message);
		throw err;
	}
}

/**
 * Run a form action, then go to the page it returns, so a reload does not send the form again.
 * A refusal goes back to the form with its message.
 */
export async function act(work: () => string | Promise<string>) {
	let to: string;
	try {
		to = await work();
	} catch (err) {
		if (err instanceof CharacterError) return fail(err.status, { message: err.message });
		throw err;
	}
	redirect(303, to);
}
