/**
 * Apocalypto rules engine. Pure functions only: no I/O, so it runs in the browser and on the
 * server alike. Give it a compiled ruleset (from @sw-char/data) and a character document.
 */
export * from './dice.ts';
export * from './character.ts';
export { Rules, type ItemOf } from './rules.ts';
export { derive, priceSkill, torsoArmor, type Derived } from './derive.ts';
export {
	evaluate,
	type BuildSummary,
	type Evaluation,
	type Issue,
	type Severity
} from './evaluate.ts';
export {
	ATTRIBUTE_ORDER,
	compactStatBlock,
	formatToughness,
	statBlock,
	toMarkdown,
	toText,
	type StatBlock,
	type StatLineKey
} from './statblock.ts';
