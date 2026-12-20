/**
 * Compile every ruleset and write compiled/<id>.gm.json and compiled/<id>.player.json.
 * The compiled files are committed: CI and the web app never need the YAML toolchain.
 *
 *   pnpm --filter @sw-char/data build
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { compileRuleset, forAudience } from '../src/compile.ts';
import { COMPILED_DIR, loadLayers, serialize } from '../src/load.ts';
import { RULESETS } from '../src/rulesets.ts';

const layers = loadLayers();
let failed = false;
mkdirSync(COMPILED_DIR, { recursive: true });
for (const rs of RULESETS) {
	const { ruleset, errors, warnings } = compileRuleset(rs, layers);
	for (const w of warnings) console.warn(`warning: ${w}`);
	if (errors.length) {
		for (const e of errors) console.error(`error: ${e}`);
		console.error(`${rs.id}: ${errors.length} errors; nothing written`);
		failed = true;
		continue;
	}
	for (const audience of ['gm', 'player'] as const) {
		writeFileSync(
			path.join(COMPILED_DIR, `${rs.id}.${audience}.json`),
			serialize(forAudience(ruleset, audience))
		);
	}
	console.log(
		`${rs.id}: ${ruleset.items.length} items, ${ruleset.banned.length} banned, ${warnings.length} warnings`
	);
}
process.exit(failed ? 1 : 0);
