/**
 * Apocalypto rules engine. Pure functions only: no I/O, so it runs in the browser and on the
 * server alike. Give it a compiled ruleset (from @sw-char/data) and a character document.
 */
export * from './dice.ts';
export * from './character.ts';
export * from './profile.ts';
export { Rules, type ItemOf } from './rules.ts';
export { derive, paidSpecializations, priceSkill, type Derived } from './derive.ts';
export {
	armorKey,
	partOfAnother,
	stack,
	torsoArmor,
	usualTop,
	wornPieces,
	type ArmorPiece,
	type Layer
} from './armor.ts';
export {
	agilityPenalty,
	burdenText,
	paceUnder,
	type Burden,
	type BurdenItem,
	type LoadLevel
} from './burden.ts';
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
export {
	isAdvanced,
	isMachineGun,
	offSpecialization,
	specName,
	weaponLines,
	weaponsIn,
	type WeaponLine
} from './weapons.ts';
export { roll20Character, roll20Command, type Roll20Character, type Roll20Row } from './roll20.ts';
export {
	calm as calmState,
	changeState,
	painOf,
	Condition,
	describeChange,
	fire,
	fitState,
	gearAsIs,
	gunKey,
	FAULT_NAMES,
	gearName,
	plateName,
	FLAG_NAMES,
	FLAGS,
	freshState,
	GunState,
	healedTo,
	isDistracted,
	isOut,
	isVulnerable,
	kindsFor,
	loadedIn,
	playProfile,
	PlayState,
	reload,
	roundsOf,
	roundsText,
	roundsKept,
	magsText,
	magsFor,
	swapMag,
	fillMag,
	addMag,
	setMag,
	dropMag,
	moveGun,
	countOf,
	standing,
	startOfTurn,
	StatePatch,
	strayGear,
	traitPenalty,
	wearNow,
	type Fault,
	type Flag,
	type Gearbox,
	type Gun,
	type PlayProfile,
	type Rounds,
	wornName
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
	plan as planStep,
	replay as replayFight,
	type Ask,
	type Chances,
	type Joiner,
	type Step,
	UNNAMED
} from './combat/fight.ts';
export {
	combatantOf,
	countdown,
	currentUnit,
	emptyFight,
	fighterKey,
	FightError,
	isActive,
	membersOf,
	REVEALS,
	roundOver,
	SIDE_NAMES,
	type Combatant,
	type Fight,
	type Reveal,
	type Side,
	type Unit
} from './combat/table.ts';
export {
	playerView,
	replayWatched,
	type PlayerView,
	type SeenAttack,
	type SeenHit,
	type SeenShot,
	type SeenOwed,
	type SeenRoll,
	type SeenMine,
	type SeenTrait,
	type SeenTry,
	type SeenToken,
	type SeenTurn,
	type Watched
} from './combat/watch.ts';
export {
	AUTOMATED,
	fighter,
	has as hasTrait,
	isAttribute,
	isAutomated,
	remindersAt,
	SKILLS,
	traitOf,
	UNARMED,
	type Arm,
	type Caster,
	type Fighter,
	type FightTrait
} from './combat/fighter.ts';
export {
	CALLED,
	CheckAsk,
	RANGES,
	readRollAsk,
	RollAsks,
	unsettled,
	type AttackMatter,
	AttackOptions,
	type CheckMatter,
	type Matter,
	type Purpose,
	type RollAsk,
	type RollInput,
	type Shot,
	Target,
	type TableDice
} from './combat/matter.ts';
export {
	counts,
	active as activeMods,
	attackerMods,
	checkMods,
	diceFor,
	inMelee,
	isOn,
	isShot,
	parryMods,
	pushesWith,
	resistMods,
	resistsWith,
	roundsFor,
	soakMods,
	targetMods,
	targetNumber,
	traitName as traitNameOf,
	TRAIT_FOR,
	type Mod
} from './combat/mods.ts';
export { canHurt, damageMods, outcomeOf } from './combat/damage.ts';
export { breaks, finishDoubts, held, owedAt, owedText } from './combat/hands.ts';
export { cannotAttack, castMods, damageText, planRoll } from './combat/act.ts';
export { rollText } from './combat/draft.ts';
export { leastCost, POWERS, turnsOf, type PowerRule } from './combat/powers.ts';
export {
	bestOf,
	plusses,
	plusText,
	readDamage,
	signed,
	type Plus,
	type TraitRoll,
	type TypedRoll
} from './combat/roll.ts';
export {
	blankMap,
	COVERS,
	distance,
	FightMap,
	fits,
	Ground,
	groundAt,
	groundText,
	maskKey,
	MAX_PIXELS,
	MAX_SIDE,
	Paint,
	paintMap,
	picturesSecret,
	pixelsPer,
	resizeMap,
	Runs,
	sizeOf,
	Spot,
	squaresOf,
	TILE,
	tileMask,
	tileOf,
	tilesOf,
	YARDS,
	Picture,
	type Run,
	type SeenMap,
	type TileSize
} from './combat/map.ts';
export { fightRecord, type FightRecord } from './combat/record.ts';
export { isCold, LIGHTS, lightName, lightNote } from './combat/light.ts';
export {
	actsOf,
	attackCost,
	cannotAct,
	checkCost,
	isCounted,
	loadAll,
	loadLeft,
	MOST_ACTIONS,
	sameLoad,
	type Load
} from './combat/actions.ts';
export { gunTrouble, playerAsk, PlayerRequest } from './combat/player.ts';
export type { BennyUse } from './combat/watch.ts';
export type { SeenCombatant } from './combat/seen.ts';
export type { SeenDeed, SeenOutcome } from './combat/deeds.ts';
export {
	Battery,
	VehicleDoc,
	VehicleEquipment,
	VehicleModEntry,
	VehicleMount,
	VehicleOverride,
	VehiclePower,
	VehicleWeaponEntry,
	type VehicleInput
} from './vehicle/vehicle.ts';
export {
	evaluateVehicle,
	modSlots,
	weaponMount,
	type SlotLine,
	type VehicleDerived,
	type VehicleEvaluation,
	type VehicleOptions
} from './vehicle/evaluate.ts';
export {
	batteryOf,
	rangeOf,
	suggestedGallonsPerDay,
	type VehicleRange,
	type WeightLine
} from './vehicle/power.ts';
export {
	vehicleMarkdown,
	vehicleProfile,
	vehicleText,
	vehicleToughness,
	type VehicleProfile,
	type VehicleWeaponLine
} from './vehicle/profile.ts';
export { vehicleWorksheet, type VehicleWorksheet } from './vehicle/worksheet.ts';
export { compareVehicles, type CompareRow, type Comparison } from './vehicle/compare.ts';
export * from './community/index.ts';
export * from './calendar/index.ts';
