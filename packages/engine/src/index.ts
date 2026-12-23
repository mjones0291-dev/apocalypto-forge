/**
 * Apocalypto rules engine. Pure functions only: no I/O, so it runs in the browser and on the
 * server alike. Give it a compiled ruleset (from @sw-char/data) and a character document.
 */
export * from './dice.ts';
export * from './character.ts';
export * from './profile.ts';
export { Rules, type ItemOf } from './rules.ts';
export { derive, paidSpecializations, priceSkill, torsoArmor, type Derived } from './derive.ts';
export { creationBudget, type CreationBudget } from './creation.ts';
export {
	evaluate,
	type BuildSummary,
	type Evaluation,
	type Issue,
	type Severity
} from './evaluate.ts';
export {
	sheetOptions,
	StepOptions,
	stepOptions,
	type Option,
	type OptionStatus,
	type SkillOption
} from './options.ts';
export { describeRequirement, type State } from './state.ts';
export * from './archetype.ts';
export { formatSeed, parseSeed, reroll, SEED_PARTS, type Seed, type SeedPart } from './random.ts';
export {
	findArchetype,
	generate,
	generateSquad,
	leastAdvances,
	type AgeBand,
	type Generated,
	type GenerateOptions,
	type GeneratorData,
	type Sex,
	type SquadMember
} from './generate.ts';
export {
	abilityText,
	ATTRIBUTE_ORDER,
	compactStatBlock,
	formatToughness,
	statBlock,
	toMarkdown,
	toText,
	type StatBlock,
	type StatLineKey
} from './statblock.ts';
export { characterSheet, netDice, signedNumber, type Sheet, type SheetItem } from './sheet.ts';
export { offSpecialization, specName, weaponLines, weaponsIn, type WeaponLine } from './weapons.ts';
export { roll20Character, roll20Command, type Roll20Character, type Roll20Row } from './roll20.ts';
export {
	calm as calmState,
	changeState,
	Condition,
	describeChange,
	fire,
	fitState,
	FLAG_NAMES,
	FLAGS,
	freshState,
	GunState,
	isDistracted,
	isOut,
	isVulnerable,
	loadedIn,
	playProfile,
	PlayState,
	reload,
	standing,
	startOfTurn,
	StatePatch,
	strayGear,
	traitPenalty,
	wearNow,
	type Flag,
	type Gearbox,
	type Gun,
	type PlayProfile
} from './combat/state.ts';
export {
	cardText,
	cardValue,
	DECK,
	isJoker,
	JOKERS,
	readCard,
	SUITS,
	type Card
} from './combat/cards.ts';
export {
	apply as applyStep,
	combatantOf,
	countdown,
	currentUnit,
	emptyFight,
	FightError,
	isActive,
	membersOf,
	plan as planStep,
	replay as replayFight,
	roundOver,
	SIDE_NAMES,
	type Ask,
	type Chances,
	type Combatant,
	type Fight,
	type Joiner,
	type Side,
	type Step,
	type Unit
} from './combat/fight.ts';
