import { z } from 'zod';

/**
 * Rules-data schemas.
 *
 * No book prose is stored: a record holds mechanics, a one-line paraphrase in our own words
 * and a citation. Requirements and effects are strings in the small DSL of dsl.ts, so the
 * data stays readable in YAML and the engine can still evaluate it.
 */

/** Books and documents a rule can come from. Keys match the v2.0 reference's abbreviations. */
export const BookId = z.enum([
	'SWADE',
	'DLWW',
	'DLWC',
	'HC',
	'FC',
	'SFC',
	'SPC',
	'HoE',
	'HoEC',
	'BE',
	'TA',
	'APOC',
	'RH',
	'R20'
]);
export type BookId = z.infer<typeof BookId>;

/** Where a rule is printed: a book page, or a section of the Apocalypto reference. */
export const Citation = z.strictObject({
	book: BookId,
	/** Printed page number, as the reference cites it (SWADE p. 43). */
	page: z.number().int().positive().optional(),
	/** Section of the Apocalypto reference ("5"), for house rules. */
	section: z.string().optional()
});
export type Citation = z.infer<typeof Citation>;

/** The provenance tags the v2.0 reference puts on every rule heading. */
export const Provenance = z.enum([
	'SWADE',
	'DL',
	'HC',
	'FC',
	'SFC',
	'SPC',
	'SUPP',
	'APOC',
	'APOC, adapted',
	'NEW',
	'PROPOSED'
]);
export type Provenance = z.infer<typeof Provenance>;

/** Who may see an item: players see Part I material only. */
export const Visibility = z.enum(['player', 'gm']);
export type Visibility = z.infer<typeof Visibility>;

/**
 * Whether a character may take an item freely. `gm` items need the GM's agreement
 * (Cyborg, Horror Companion Hindrances): the builder allows them with a warning.
 */
export const Access = z.enum(['open', 'gm']);
export type Access = z.infer<typeof Access>;

export const RankId = z.enum(['novice', 'seasoned', 'veteran', 'heroic', 'legendary']);
export type RankId = z.infer<typeof RankId>;

export const AttributeId = z.enum(['agility', 'smarts', 'spirit', 'strength', 'vigor']);
export type AttributeId = z.infer<typeof AttributeId>;

export const Availability = z.enum(['C', 'U', 'S', 'R', 'VR']);

const Id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'ids are kebab-case');

/** When in a fight a trait may matter: what the page puts it beside. */
export const Moment = z.enum([
	/** Its own attack, or one against it. */
	'attack',
	'attacked',
	/** The damage it does, and the damage done to it. */
	'damage',
	'hurt',
	'soak',
	/** Shaking off Shaken and Stunned. */
	'recover',
	'fear',
	/** Its own Test, or one against it. */
	'test',
	'tested',
	'cast',
	'heal',
	/** Brought down: Incapacitation and Bleeding Out. */
	'down',
	/** Its turn: the cards, movement, how many actions. */
	'turn',
	/** Any other Trait roll. */
	'roll'
]);
export type Moment = z.infer<typeof Moment>;
/** Empty when it has been looked at and has no bearing on a fight. */
const combat = z.array(Moment).optional();

/**
 * Fields every record has, without defaults. Patches are checked against the partial of
 * this shape, so a patch that sets one field can never reset another to its default.
 */
const coreShape = {
	id: Id,
	name: z.string().min(1),
	source: Citation,
	provenance: Provenance,
	visibility: Visibility,
	access: Access,
	/** Creation only (Harrowed, a Knack): not available as an Advance. */
	creationOnly: z.boolean(),
	/** Requirement expressions (dsl.ts), all of which must hold. */
	requirements: z.array(z.string()),
	/** Effect expressions (dsl.ts) that change the sheet: Parry, Toughness, Pace, PP… */
	effects: z.array(z.string()),
	/** One line in our own words, never book text. */
	summary: z.string().min(1).max(240),
	/** Set by the extraction pass; a reviewer clears it after checking the mechanics. */
	needsReview: z.boolean()
} as const;

const core = {
	...coreShape,
	visibility: coreShape.visibility.default('player'),
	access: coreShape.access.default('open'),
	creationOnly: coreShape.creationOnly.default(false),
	requirements: coreShape.requirements.default([]),
	effects: coreShape.effects.default([]),
	needsReview: coreShape.needsReview.default(false)
};

export const EdgeCategory = z.enum([
	'background',
	'combat',
	'leadership',
	'power',
	'professional',
	'social',
	'weird',
	'legendary',
	'harrowed',
	'cyber'
]);

export const Attribute = z.strictObject({ ...core, kind: z.literal('attribute') });

export const Skill = z.strictObject({
	...core,
	kind: z.literal('skill'),
	attribute: AttributeId,
	/** Every character has it at d4 (SWADE p. 14), subject to the ruleset's core list. */
	core: z.boolean().default(false),
	/** Rolled by an Arcane Background. */
	arcane: z.boolean().default(false),
	/** Uses Skill Specialization (SWADE p. 141). */
	specialized: z.boolean().default(false),
	/** Named specializations, when the ruleset lists them; open-ended otherwise. */
	specializations: z.array(z.string()).optional()
});

export const Edge = z.strictObject({
	...core,
	kind: z.literal('edge'),
	category: EdgeCategory,
	/** The Edge this one improves (Improved Dodge improves dodge). */
	improves: Id.optional(),
	/** May be taken more than once (New Powers, Power Points). */
	repeatable: z.boolean().default(false),
	/** The Edge names a choice: Arcane Background (which), Professional (which skill). */
	takes: z.enum(['arcane-background', 'skill', 'trait', 'power', 'text']).optional(),
	/** For an Arcane Background Edge, the background it grants. */
	grants: Id.optional(),
	combat
});

export const Hindrance = z.strictObject({
	...core,
	kind: z.literal('hindrance'),
	severity: z.enum(['minor', 'major', 'minor-or-major']),
	/** Effects when taken as Major, for a minor-or-major Hindrance; `effects` are the Minor's. */
	effectsMajor: z.array(z.string()).optional(),
	/** Hindrances that come with it when taken as Major (Very Young brings Small). */
	majorIncludes: z.array(Id).optional(),
	takes: z.literal('text').optional(),
	combat
});

export const PowerModifier = z.strictObject({
	id: Id,
	name: z.string(),
	/** Power Points: a number, or text such as "+1/target". */
	cost: z.union([z.number(), z.string()]),
	requirements: z.array(z.string()).default([])
});

export const Power = z.strictObject({
	...core,
	kind: z.literal('power'),
	rank: RankId,
	/** Power Points: a number, or text such as "special" or "1–3". */
	pp: z.union([z.number(), z.string()]),
	range: z.string(),
	duration: z.string(),
	/** Only the modifiers a ruleset restricts or the engine prices. */
	modifiers: z.array(PowerModifier).default([])
});

export const ArcaneBackground = z.strictObject({
	...core,
	kind: z.literal('arcane-background'),
	skill: Id,
	startingPowers: z.number().int().nonnegative(),
	startingPp: z.number().int().nonnegative(),
	/** Power ids the background may learn, or "any" (SWADE's generic backgrounds). */
	powerList: z.union([z.literal('any'), z.array(Id)]),
	/** Powers every member starts with, counted in startingPowers (holy symbol). */
	requiredPowers: z.array(Id).default([]),
	/** The GM sets how many powers and Power Points such a caster has (Black Magic, DLWW p. 83). */
	gmSets: z.boolean().optional(),
	/** The GM agrees to each power a player character learns (the Gifted, Section 6). */
	gmPowers: z.boolean().optional()
});

/**
 * A weapon's specialization: shooting/<pistol|long-gun>/<muzzle-loading|manual|self-loading>,
 * shooting/support, shooting/bow, fighting/<unarmed|short-blade|long-blade|axe-club|pole-arm>,
 * athletics (thrown), or none.
 */
export const WeaponSpec = z
	.string()
	.regex(
		/^(shooting\/(pistol|long-gun)\/(muzzle-loading|manual|self-loading)|shooting\/(support|bow)|fighting\/(unarmed|short-blade|long-blade|axe-club|pole-arm)|athletics|none)$/
	);

export const Weapon = z.strictObject({
	...core,
	kind: z.literal('weapon'),
	/** What a gear list may call it instead: "revolver", "MP5", "underbarrel GL". */
	aliases: z.array(z.string().min(2)).optional(),
	weaponType: z.enum(['melee', 'ranged', 'thrown', 'explosive']),
	spec: WeaponSpec,
	range: z.string().optional(),
	damage: z.string(),
	ap: z.union([z.number(), z.string()]).optional(),
	rof: z.string().optional(),
	shots: z.string().optional(),
	minStr: z.string().optional(),
	weight: z.union([z.number(), z.string()]).optional(),
	/** Silver dollars; null when the item is never sold. */
	cost: z.number().nullable().optional(),
	/** What it is worth in a deal, when it is not sold. */
	dealValue: z.number().optional(),
	mv: z.number().optional(),
	availability: Availability.optional(),
	velocity: z.enum(['HV', 'LV']).optional(),
	heavyWeapon: z.boolean().default(false),
	caliber: z.string().optional(),
	/** Profiles of loads or modes (grenade-launcher rounds, shotgun ammunition). */
	modes: z
		.array(
			z.strictObject({
				name: z.string(),
				range: z.string().optional(),
				damage: z.string(),
				ap: z.union([z.number(), z.string()]).optional(),
				heavyWeapon: z.boolean().optional(),
				velocity: z.enum(['HV', 'LV']).optional()
			})
		)
		.optional(),
	notes: z.string().optional()
});

export const Armor = z.strictObject({
	...core,
	kind: z.literal('armor'),
	/** What a gear list may call it instead: "TALOS suit". */
	aliases: z.array(z.string().min(2)).optional(),
	armor: z.number().int().nonnegative(),
	covers: z.array(z.enum(['head', 'torso', 'arms', 'legs'])),
	/** soft: −4 against low-velocity hits only; plate: flat Armor (Section 7). */
	ballistic: z.enum(['none', 'soft', 'plate']).default('none'),
	/** A plate that breaks: a high-velocity round it stops cracks it on this or less on a d6. */
	breaks: z.number().int().min(1).max(6).optional(),
	minStr: z.string().optional(),
	weight: z.number().optional(),
	cost: z.number().nullable().optional(),
	availability: Availability.optional(),
	/** Armor that is part of this: a vest with inserts is one piece, not two layers (Section 7). */
	includes: z.array(Id).optional(),
	/** It bears its own weight, and asks no Strength, while it has power (Section 8). */
	powered: z.boolean().optional(),
	/** Shields. */
	parry: z.number().int().optional(),
	cover: z.number().int().optional(),
	notes: z.string().optional()
});

export const Augmentation = z.strictObject({
	...core,
	kind: z.literal('augmentation'),
	strain: z.number().int().nonnegative(),
	/** Times it may be installed (Toughness ×2). */
	maxRanks: z.number().int().positive().default(1),
	/** The implant names a choice: Attribute Increase (which attribute), Skill Bonus (which skill). */
	takes: z.enum(['attribute', 'skill', 'text']).optional(),
	combat
});

export const Gear = z.strictObject({
	...core,
	kind: z.literal('gear'),
	/** The heading it is listed under. */
	group: z.string().optional(),
	/** What a gear list may call it instead: "NVGs", "pack". */
	aliases: z.array(z.string().min(2)).optional(),
	cost: z.number().nullable().optional(),
	/** In pounds; absent where no book gives one. */
	weight: z.number().optional(),
	/** False for what carries itself, or is on a horse or a vehicle: it is no load (SWADE p. 67). */
	carried: z.boolean().optional(),
	availability: Availability.optional()
});

export const Background = z.strictObject({
	...core,
	kind: z.literal('background'),
	/** Skill and Hindrance ids the background suggests; it grants nothing. */
	suggestedSkills: z.array(z.string()).default([]),
	suggestedHindrances: z.array(Id).default([]),
	kit: z.string().optional()
});

/**
 * A monstrous ability (SWADE pp. 175-178): what a creature has in place of Edges. GM-only unless
 * a layer says otherwise, since only the GM builds creatures.
 */
export const Ability = z.strictObject({
	...core,
	visibility: Visibility.default('gm'),
	kind: z.literal('ability'),
	/** It names a number (Size 2, Fear -2) or words (Weakness (Silver)). Effects count per point. */
	takes: z.enum(['number', 'text']).optional(),
	/** How it prints once named: `{n}`, `{+n}` with its sign, `{text}`. The name alone otherwise. */
	label: z.string().optional(),
	combat
});

export const Item = z.discriminatedUnion('kind', [
	Attribute,
	Skill,
	Edge,
	Hindrance,
	Power,
	ArcaneBackground,
	Weapon,
	Armor,
	Augmentation,
	Gear,
	Background,
	Ability
]);
export type Item = z.infer<typeof Item>;
export type ItemInput = z.input<typeof Item>;
export type ItemKind = Item['kind'];
export const ITEM_KINDS = Item.options.map((o) => o.shape.kind.value) as ItemKind[];

/** Fields a patch may set: any field of any kind, with no defaults. Re-validated after merge. */
export const PatchSet = z
	.record(z.string(), z.unknown())
	.refine((s) => !('id' in s || 'kind' in s), {
		message: 'a patch cannot change id or kind'
	});

const OpKind = z.enum(ITEM_KINDS as [ItemKind, ...ItemKind[]]);

/** A layer changes the layers beneath it with these operations. Ids are unique per kind. */
export const LayerOp = z.discriminatedUnion('op', [
	z.strictObject({ op: z.literal('add'), item: z.unknown() }),
	z.strictObject({
		op: z.literal('replace'),
		id: Id,
		kind: OpKind.optional(),
		item: z.unknown(),
		reason: z.string()
	}),
	z.strictObject({
		op: z.literal('patch'),
		id: Id,
		/** Needed only when the id names items of two kinds. */
		kind: OpKind.optional(),
		/** Fields to overwrite. */
		set: PatchSet.optional(),
		/** Array fields to extend (an Arcane Background's powerList, a skill's specializations). */
		append: z.record(z.string(), z.array(z.unknown())).optional(),
		/** Values to take out of array fields; each must be present. */
		remove: z.record(z.string(), z.array(z.unknown())).optional(),
		reason: z.string()
	}),
	z.strictObject({ op: z.literal('ban'), id: Id, kind: OpKind.optional(), reason: z.string() }),
	/**
	 * Ban every item of a kind that came from a layer, except those listed: "from DLWW,
	 * these Edges". Items added by later layers are unaffected.
	 */
	z.strictObject({
		op: z.literal('restrict'),
		kind: OpKind,
		layer: z.string(),
		allow: z.array(Id),
		reason: z.string()
	})
]);
export type LayerOp = z.infer<typeof LayerOp>;

/** One YAML file of a layer. Items are implicit adds; ops follow them. */
export const LayerFile = z.strictObject({
	layer: z.string(),
	items: z.array(z.unknown()).default([]),
	ops: z.array(LayerOp).default([])
});
export type LayerFile = z.infer<typeof LayerFile>;

/** A ruleset is an ordered list of layers plus the setting switches it turns on. */
export const Ruleset = z.strictObject({
	id: z.string(),
	name: z.string(),
	version: z.string(),
	layers: z.array(z.string()).min(1),
	settings: z.record(z.string(), z.union([z.boolean(), z.number(), z.string()])).default({})
});
export type Ruleset = z.infer<typeof Ruleset>;

/** Every field name any item kind has, for checking patch keys. */
export const ITEM_FIELDS = new Set(Item.options.flatMap((o) => Object.keys(o.shape)));
export { coreShape };
