import { json } from '@sveltejs/kit';
import { getDb } from '#lib/server/app.ts';
import { schemaVersion } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	const row = getDb().prepare('PRAGMA user_version').get() as { user_version: number };
	const ok = Number(row.user_version) === schemaVersion;
	return json({ ok, schema: Number(row.user_version) }, { status: ok ? 200 : 503 });
};
