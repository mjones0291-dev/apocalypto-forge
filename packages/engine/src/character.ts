/**
 * The character document: what the roster stores and the builders edit. It records choices
 * only; every number on the sheet is derived from it by the engine.
 */
import { AttributeId } from '@sw-char/data';
import { z } from 'zod';

const Id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'ids are kebab-case');
export const DieSize = z.union([
	z.literal(4),
	z.literal(6),
	z.literal(8),
	z.literal(10),
	z.literal(12)
]);

export const Attributes = z.strictObject({
	agility: DieSize,
	smarts: DieSize,
	spirit: DieSize,
	strength: DieSize,
	vigor: DieSize
});

export const SkillEntry = z.strictObject({
	id: Id,
	die: DieSize,
	/**
	 * A stated +N past d12, for an NPC sheet only. Implants and Edges add their own bonuses;
	 * a stated one that nothing backs is flagged.
	 */
	bonus: z.number().int().positive().optional(),
	specializations: z.array(z.string()).default([]),
	/** Free text, for a skill such as Language (Spanish). */
	text: z.string().optional(),
	/** On a monster, the name of something it rolls that the ruleset has no skill for. */
	name: z.string().trim().min(1).max(60).optional()
});

/**
 * A monstrous ability: one of the ruleset's, with the number or words it names, or one of the
 * GM's own.
 */
export const AbilityEntry = z.union([
	z.strictObject({
		id: Id,
		value: z.number().int().min(-20).max(40).optional(),
		text: z.string().max(400).optional()
	}),
	z.strictObject({ name: z.string().trim().min(1).max(80), text: z.string().max(400).optional() })
]);

/** An Edge as taken: its choice (which background, which skill) and the powers it brings. */
export const EdgeEntry = z.strictObject({
	id: Id,
	choice: z.string().optional(),
	/** Powers learned with this Edge: an Arcane Background's starting powers, New Powers' two. */
	powers: z.array(Id).optional()
});

export const HindranceEntry = z.strictObject({
	id: Id,
	/** Required for a Hindrance that may be Minor or Major. */
	major: z.boolean().optional(),
	text: z.string().optional()
});

export const AugmentationEntry = z.strictObject({
	id: Id,
	/** The attribute or skill an implant such as Attribute Increase applies to. */
	choice: z.string().optional(),
	/** Section 8: biotech is grown, cyber is built; only cyber troubles magic (Section 6). */
	type: z.enum(['cyber', 'biotech']),
	/**
	 * When it went in, for a ledger: 0 at creation, N after Advance N. Requirements checked
	 * before then ignore it. Omitted, it went in after the last Advance and counts only on the
	 * finished character.
	 */
	installed: z.number().int().nonnegative().optional()
});

const Location = z.enum(['head', 'torso', 'arms', 'legs']);
/** Worn armor: a ruleset id, or a piece the ruleset does not list. */
export const ArmorRef = z.union([
	Id,
	z.strictObject({
		name: z.string().trim().min(1).max(80),
		armor: z.number().int().min(0).max(30),
		covers: z.array(Location),
		minStr: z
			.string()
			.regex(/^d(4|6|8|10|12)$/)
			.optional(),
		weight: z.number().min(0).max(1000).optional()
	})
]);

/**
 * A skill Advance raises one skill at or above its linked attribute, or two lower ones,
 * a new skill at d4 counting as a lower one (SWADE p. 55). `{ id, specialization }` buys a
 * new specialized skill with that specialization, or adds one to a skill already held;
 * `{ id, text }` buys a skill such as Language (Spanish).
 */
export const SkillRaise = z.union([
	Id,
	z.strictObject({ id: Id, specialization: z.string().optional(), text: z.string().optional() })
]);

export const Advance = z.union([
	EdgeEntry.extend({ edge: Id }).omit({ id: true }),
	z.strictObject({ attribute: AttributeId }),
	z.strictObject({ skills: z.array(SkillRaise).min(1).max(2) }),
	z.strictObject({ hindrance: Id, to: z.enum(['minor', 'removed']) })
]);

export const Creation = z.strictObject({
	attributes: Attributes,
	/** Section 4: the fifth core skill. */
	coreSkill: z.string(),
	skills: z.array(SkillEntry),
	hindrances: z.array(HindranceEntry).default([]),
	/** How the Hindrance points were spent: 2 an attribute step or Edge, 1 a skill point. */
	hindrancePoints: z
		.strictObject({
			attributes: z.number().int().nonnegative().default(0),
			edges: z.number().int().nonnegative().default(0),
			skills: z.number().int().nonnegative().default(0)
		})
		.default({ attributes: 0, edges: 0, skills: 0 }),
	edges: z.array(EdgeEntry).default([])
});

/** A character built from creation through each Advance in order. */
export const LedgerBuild = z.strictObject({
	mode: z.literal('ledger'),
	creation: Creation,
	advances: z.array(Advance).max(100).default([]),
	/** Where the Advance order is a reconstruction, not the player's record, say so. */
	note: z.string().optional()
});

/** A character as a finished sheet: for NPCs and monsters, checked but not priced. */
export const SheetBuild = z.strictObject({
	mode: z.literal('sheet'),
	advances: z.number().int().nonnegative().max(100),
	attributes: Attributes,
	/** What an attribute has past its die: Strength d12+2, or a cat's d4−3. */
	attributeBonus: z.partialRecord(AttributeId, z.number().int().min(-3).max(40)).optional(),
	/** Smarts on the animal scale: d6 (A) (SWADE p. 180). */
	animal: z.boolean().optional(),
	/** A creature's own Pace and running die, before any Edge; 6 and d6 otherwise. */
	pace: z.number().int().min(0).max(100).optional(),
	runningDie: DieSize.optional(),
	coreSkill: z.string().optional(),
	skills: z.array(SkillEntry),
	hindrances: z.array(HindranceEntry).default([]),
	edges: z.array(EdgeEntry).default([])
});

/** The GM's approval of something the rules leave to the GM: `power:scrying`, `edge:x`. */
export const Approval = z.strictObject({ ref: z.string(), reason: z.string() });

/** A sheet value the GM keeps against the rules (an NPC's 25 Power Points). */
export const Override = z.strictObject({
	stat: z.enum(['pp', 'powers', 'parry', 'toughness', 'pace']),
	value: z.number(),
	reason: z.string()
});

export const CharacterDoc = z.strictObject({
	schema: z.literal(1),
	ruleset: z.string(),
	name: z.string().trim().min(1).max(120),
	/** pc: strict; npc and monster: rule breaks are warnings (overrides need a reason). */
	kind: z.enum(['pc', 'npc', 'monster']),
	wildCard: z.boolean(),
	/** Section 5: where the character came from. It grants nothing on the sheet. */
	background: Id.optional(),
	/** A line on who the character is, and whom he or she knows at Radio Hill. */
	concept: z.string().max(2000).optional(),
	ties: z.string().max(2000).optional(),
	/** Gear in the player's words; armor that counts toward Toughness is under `worn`. */
	gear: z.array(z.string().min(1).max(300)).max(100).default([]),
	/** Advances the character will have once the open ones are chosen (18 for a veteran). */
	targetAdvances: z.number().int().nonnegative().max(100).optional(),
	/**
	 * Creation and this many Advances are settled: an approved character's, or those Section 16
	 * sets for a veteran. The GM may change them; the player chooses only what comes after.
	 */
	setAdvances: z.number().int().nonnegative().optional(),
	/** Held the veterans' free specializations, which are gone. Saved versions still have it. */
	options: z
		.unknown()
		.optional()
		.transform(() => undefined),
	build: z.discriminatedUnion('mode', [LedgerBuild, SheetBuild]),
	/** Monstrous abilities, in the order they print; a player character has none. */
	abilities: z.array(AbilityEntry).max(60).optional(),
	/** Where the profile comes from: "SWADE p. 181", "Section 24". */
	source: z.string().max(120).optional(),
	augmentations: z.array(AugmentationEntry).default([]),
	/** The implants the player asks to have, all of them, until the GM agrees or refuses. */
	implantsAsked: z.array(AugmentationEntry).max(30).optional(),
	worn: z
		.strictObject({
			armor: z.array(ArmorRef).default([]),
			shield: Id.optional(),
			/**
			 * The pieces worn over others, by id or by name; the rest are the base layer. Absent on
			 * a character whose layers nobody has chosen: there the best two count.
			 */
			top: z.array(z.string().max(80)).max(20).optional()
		})
		.default({ armor: [] }),
	/** What the player says of an entry on the gear list: its weight in all, or that it is not on them. */
	carry: z
		.array(
			z.strictObject({
				item: z.string().min(1).max(300),
				weight: z.number().min(0).max(10000).optional(),
				left: z.boolean().optional()
			})
		)
		.max(100)
		.optional(),
	approvals: z.array(Approval).default([]),
	overrides: z.array(Override).default([]),
	/**
	 * A note printed after a power's name in the stat block, by power id: its trapping ("a faint
	 * blue glow"), or a remark such as "HC" for the Horror Companion's version.
	 */
	powerNotes: z.record(z.string(), z.string()).optional(),
	notes: z.string().max(10000).optional()
});

export type CharacterDoc = z.infer<typeof CharacterDoc>;
export type CharacterInput = z.input<typeof CharacterDoc>;
export type Advance = z.infer<typeof Advance>;
export type SkillEntry = z.infer<typeof SkillEntry>;
export type EdgeEntry = z.infer<typeof EdgeEntry>;
export type HindranceEntry = z.infer<typeof HindranceEntry>;
export type AugmentationEntry = z.infer<typeof AugmentationEntry>;
export type ArmorRef = z.infer<typeof ArmorRef>;
export type AbilityEntry = z.infer<typeof AbilityEntry>;
export type SheetBuild = z.infer<typeof SheetBuild>;
export type Override = z.infer<typeof Override>;
