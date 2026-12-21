import { existsSync } from 'node:fs';
import path from 'node:path';

// SvelteKit 3 has no $env modules: server code reads process.env. In development, load
// apps/web/.env if present (on fly.io the values come from secrets and fly.toml).
if (process.env.NODE_ENV !== 'production' && existsSync('.env')) {
	process.loadEnvFile('.env');
}

export const config = {
	dataDir: path.resolve(process.env.DATA_DIR ?? './data'),
	gmBootstrap: {
		username: process.env.GM_BOOTSTRAP_USERNAME ?? '',
		password: process.env.GM_BOOTSTRAP_PASSWORD ?? ''
	},
	/** Set as a fly secret by the GM. Without it the AI writing is not offered. */
	anthropicKey: process.env.ANTHROPIC_API_KEY?.trim() ?? '',
	secureCookies: process.env.NODE_ENV === 'production'
};
