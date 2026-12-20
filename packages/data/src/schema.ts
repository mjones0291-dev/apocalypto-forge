import { z } from 'zod';

/**
 * Rules-data schemas. Milestone 2 fills these in; milestone 1 fixes the shape every
 * record shares so the engine and the web app can be written against it.
 *
 * No book prose is stored: a record holds mechanics, a one-line paraphrase and a citation.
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
	'APOC',
	'RH',
	'R20'
]);
export type BookId = z.infer<typeof BookId>;

/** Where a rule is printed: a book page, or a section of the Apocalypto reference. */
export const Citation = z.object({
	book: BookId,
	/** Printed page number, as the reference cites it (SWADE p. 43). */
	page: z.number().int().positive().optional(),
	/** Section of the Apocalypto reference (§5), for house rules. */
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

export const ItemKind = z.enum([
	'attribute',
	'skill',
	'edge',
	'hindrance',
	'power',
	'arcane-background',
	'weapon',
	'armor',
	'gear',
	'vehicle',
	'augmentation',
	'ability',
	'background'
]);
export type ItemKind = z.infer<typeof ItemKind>;

/** Fields every rules record has. Kind-specific schemas extend this in milestone 2. */
export const BaseItem = z.object({
	id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'ids are kebab-case'),
	name: z.string().min(1),
	kind: ItemKind,
	source: Citation,
	provenance: Provenance,
	visibility: Visibility.default('player'),
	/** Requirement expressions in the requirements DSL (milestone 2), e.g. "rank>=Veteran". */
	requirements: z.array(z.string()).default([]),
	/** Effect expressions in the effects DSL (milestone 2), e.g. "notice +2". */
	effects: z.array(z.string()).default([]),
	/** One-line summary in our own words, never book text. */
	summary: z.string().max(240)
});
export type BaseItem = z.infer<typeof BaseItem>;

/** A house layer changes the layers beneath it with these operations. */
export const LayerOp = z.discriminatedUnion('op', [
	z.object({ op: z.literal('add'), item: BaseItem }),
	z.object({ op: z.literal('replace'), id: z.string(), item: BaseItem }),
	z.object({
		op: z.literal('patch'),
		id: z.string(),
		set: BaseItem.partial().omit({ id: true })
	}),
	z.object({ op: z.literal('ban'), id: z.string(), reason: z.string() })
]);
export type LayerOp = z.infer<typeof LayerOp>;

/** A ruleset is an ordered list of layers plus the setting switches it turns on. */
export const Ruleset = z.object({
	id: z.string(),
	name: z.string(),
	version: z.string(),
	layers: z.array(z.string()).min(1),
	settings: z.record(z.string(), z.union([z.boolean(), z.number(), z.string()])).default({})
});
export type Ruleset = z.infer<typeof Ruleset>;
