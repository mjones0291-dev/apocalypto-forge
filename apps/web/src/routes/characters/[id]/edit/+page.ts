import type { CompiledRuleset } from '@sw-char/data';
import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/** The builder runs in the browser only, on the ruleset the server gives this user's role. */
export const ssr = false;

export const load: PageLoad = async ({ data, fetch }) => {
	const res = await fetch('/api/ruleset');
	if (!res.ok) error(res.status, 'The rules did not load. Reload the page to try again.');
	return { ...data, ruleset: (await res.json()) as CompiledRuleset };
};
