/**
 * Check rules data without writing anything.
 *
 *   pnpm --filter @sw-char/data check-layer <layer>   one layer alone: schemas and DSL syntax
 *   pnpm --filter @sw-char/data check-layer           the full default ruleset, ids resolved
 */
import { compileRuleset } from '../src/compile.ts';
import { loadLayers } from '../src/load.ts';
import { apocalypto2046v2 } from '../src/rulesets.ts';
import { Ruleset } from '../src/schema.ts';

const layer = process.argv[2];
const layers = loadLayers();
const rs = layer
	? Ruleset.parse({ id: `layer-${layer}`, name: layer, version: '0', layers: [layer] })
	: apocalypto2046v2;
const { ruleset, errors, warnings } = compileRuleset(rs, layers, { schemaOnly: Boolean(layer) });
for (const w of warnings) console.warn(`warning: ${w}`);
for (const e of errors) console.error(`error: ${e}`);
const byKind = new Map<string, number>();
for (const i of ruleset.items) byKind.set(i.kind, (byKind.get(i.kind) ?? 0) + 1);
const review = ruleset.items.filter((i) => i.needsReview).length;
console.log(
	`${rs.id}: ${ruleset.items.length} items (${[...byKind].map(([k, n]) => `${k} ${n}`).join(', ')}), ` +
		`${ruleset.banned.length} banned, ${review} need review, ${errors.length} errors, ${warnings.length} warnings`
);
process.exit(errors.length ? 1 : 0);
