import { createHash } from 'node:crypto';
import { requireUser } from '#lib/server/app.ts';
import type { Role } from '#lib/server/auth.ts';
import { rulesetFor } from '#lib/server/ruleset.ts';
import type { RequestHandler } from './$types';

const cache = new Map<Role, { body: string; etag: string }>();

function forRole(role: Role) {
	let hit = cache.get(role);
	if (!hit) {
		const body = JSON.stringify(rulesetFor(role));
		const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`;
		cache.set(role, (hit = { body, etag }));
	}
	return hit;
}

/** The ruleset the builder runs on in the browser: a player's never holds GM-only items. */
export const GET: RequestHandler = ({ locals, request }) => {
	const { body, etag } = forRole(requireUser(locals.user).role);
	const headers = { ETag: etag, 'Cache-Control': 'private, no-cache', Vary: 'Cookie' };
	if (request.headers.get('if-none-match') === etag)
		return new Response(null, { status: 304, headers });
	return new Response(body, { headers: { ...headers, 'Content-Type': 'application/json' } });
};
