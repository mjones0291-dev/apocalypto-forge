/**
 * A dev server for trying things out: a fresh database in the temp folder and two made-up
 * accounts, so testing never touches the development data or the real GM login. The accounts
 * exist only in that database, which each start replaces. Claude is a stand-in too, so nothing
 * here is billed or leaves this computer.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createUser } from '../src/lib/server/auth.ts';
import { openDb } from '../src/lib/server/db.ts';
import { fakeClaude } from './fake-claude.ts';

export const ACCOUNTS = [
	{ username: 'test-gm', displayName: 'Test GM', password: 'forge-test-gm', role: 'gm' },
	{ username: 'test-player', displayName: 'Pat Player', password: 'forge-test-pat', role: 'player' }
] as const;

const dir = path.join(tmpdir(), 'forge-test-data');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const db = openDb(path.join(dir, 'forge.db'));
for (const a of ACCOUNTS) await createUser(db, a);
db.close();

const port = process.argv[2] ?? '5187';
const vite = path.join(import.meta.dirname, '..', 'node_modules', 'vite', 'bin', 'vite.js');
spawn(process.execPath, [vite, 'dev', '--port', port, '--strictPort'], {
	cwd: path.join(import.meta.dirname, '..'),
	stdio: 'inherit',
	env: {
		...process.env,
		DATA_DIR: dir,
		GM_BOOTSTRAP_USERNAME: 'test-gm',
		GM_BOOTSTRAP_PASSWORD: 'forge-test-gm',
		ANTHROPIC_API_KEY: 'not-a-key',
		ANTHROPIC_BASE_URL: await fakeClaude()
	}
}).on('exit', (code) => process.exit(code ?? 0));
