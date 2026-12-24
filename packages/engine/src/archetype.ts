/**
 * Archetypes: what a random character of some kind tends to be. A person is built from creation
 * through each Advance; a Section 24 profile takes its Advances on top of its printed sheet.
 * Weights are relative within their list: a skill at 6 is raised twice as readily as one at 3.
 */
import { AttributeId } from '@sw-char/data';
import { z } from 'zod';
import { ArmorRef } from './character.ts';

const Id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'ids are kebab-case');
const Weight = z.number().min(0).max(100);

/** A weight alone, or with what the item needs said: `{ weight: 3, text: [the militia] }`. */
export const HindrancePick = z.union([
	Weight,
	z.strictObject({
		weight: Weight,
		/** For one that may be Minor or Major; both, unless this says which. */
		as: z.enum(['minor', 'major']).optional(),
		/** One of these is chosen: whom the Vow is to, what the Habit is. */
		text: z.array(z.string()).min(1).optional()
	})
]);
export const EdgePick = z.union([
	Weight,
	z.strictObject({
		weight: Weight,
		/** What an Edge that names something may name; any legal one when left out. */
		choices: z.array(z.string()).min(1).optional()
	})
]);

/** Weights an archetype can draw on by name; its own win over a pool's. */
export const Pool = z.strictObject({
	attributes: z.partialRecord(AttributeId, Weight).default({}),
	skills: z.record(Id, Weight).default({}),
	hindrances: z.record(Id, HindrancePick).default({}),
	edges: z.record(Id, EdgePick).default({})
});
export type Pool = z.infer<typeof Pool>;

/** A weapon and what goes with it, and the specialization its owner therefore has. */
export const Loadout = z.strictObject({
	weight: Weight.default(1),
	/** Only for player characters, or only for NPCs (Republic gear on issue). */
	for: z.enum(['pc', 'npc']).optional(),
	/** The first specialization of a skill: `shooting: Long Gun, Manual`. */
	specializations: z.record(Id, z.string()).default({}),
	gear: z.array(z.string().max(300)).default([]),
	armor: z.array(ArmorRef).default([])
});
export type Loadout = z.infer<typeof Loadout>;

const shared = {
	id: Id,
	name: z.string().min(1).max(80),
	/** One line for the list. */
	summary: z.string().max(200),
	/** Heading it is listed under. */
	group: z.string(),
	/** Section 24's people and creatures are the GM's. */
	gm: z.boolean().default(false),
	pools: z.array(Id).default([]),
	skills: Pool.shape.skills,
	edges: Pool.shape.edges,
	attributes: Pool.shape.attributes,
	/** Further specializations worth having, by skill, and texts for a skill such as Language. */
	specializations: z.record(Id, z.array(z.string()).min(1)).default({}),
	/** How Advances are spent, by weight. */
	mix: z
		.strictObject({ edge: Weight, skill: Weight, attribute: Weight })
		.default({ edge: 5, skill: 4, attribute: 5 }),
	/** Powers to learn, by weight. */
	powers: z.record(Id, Weight).default({}),
	/** Name list, for one who has a name. */
	names: Id.optional(),
	/** A title before the name: "Sergeant". */
	title: z.string().max(40).optional(),
	/** Youngest and oldest. */
	age: z.tuple([z.number().int(), z.number().int()]).default([18, 60])
};

export const PersonArchetype = z.strictObject({
	...shared,
	hindrances: Pool.shape.hindrances,
	background: Id.optional(),
	/** Attribute dice bought before any others: Spirit d8 for a shaman. */
	minimum: z.partialRecord(AttributeId, z.union([z.literal(6), z.literal(8)])).default({}),
	/** Section 4: which fifth core skill this one may have. */
	core: z.array(z.enum(['craft', 'driving', 'riding'])).min(1),
	/** Skills bought up to at least this die before any others. */
	train: z.record(Id, z.union([z.literal(4), z.literal(6), z.literal(8)])).default({}),
	/** The Arcane Background, taken at creation. */
	arcane: Id.optional(),
	loadouts: z.array(Loadout).min(1)
});

export const ProfileArchetype = z.strictObject({
	...shared,
	/** The bestiary profile it starts from, exactly as printed when it has no more Advances. */
	profile: Id,
	/** A Wild Card, or a person who has a name even as an Extra. */
	wildCard: z.boolean().optional()
});

export type PersonArchetype = z.infer<typeof PersonArchetype>;
export type ProfileArchetype = z.infer<typeof ProfileArchetype>;
export type Archetype = PersonArchetype | ProfileArchetype;

/** A band of adversaries: each member is one stat block and how many share it. */
export const Squad = z.strictObject({
	id: Id,
	name: z.string().min(1).max(120),
	summary: z.string().max(200),
	members: z
		.array(
			z.strictObject({
				archetype: Id,
				/** How many, or the fewest and the most. */
				count: z.union([
					z.number().int().positive(),
					z.tuple([z.number().int().positive(), z.number().int().positive()])
				]),
				/** Its usual Advances, when not the fewest it can have. */
				advances: z.number().int().positive().optional()
			})
		)
		.min(1)
});
export type Squad = z.infer<typeof Squad>;

const NameList = z.strictObject({
	women: z.array(z.string()).min(1),
	men: z.array(z.string()).min(1),
	family: z.array(z.string()).default([]),
	/** Not people: a name is all there is to say of them. */
	ageless: z.boolean().default(false)
});

export const ArchetypeFile = z.strictObject({
	people: z.array(PersonArchetype).default([]),
	profiles: z.array(ProfileArchetype).default([]),
	squads: z.array(Squad).default([]),
	pools: z.record(Id, Pool).default({}),
	names: z.record(Id, NameList).default({}),
	/** Things that do not go together: `[hindrance:heroic, hindrance:yellow]`. */
	apart: z.array(z.tuple([z.string(), z.string()])).default([]),
	/** Craft's trades, for one whose archetype names none. */
	trades: z.array(z.string()).default([]),
	/** Habits of speech or manner, one for each person. */
	manners: z.array(z.string()).default([]),
	/** What everyone starts with, and what silver buys: armor and weapon ids of the ruleset. */
	kit: z.array(z.string()).default([]),
	/** What of the kit starts as set down, and is no load until it is picked up. */
	pack: z.array(z.string()).default([]),
	shop: z.record(Id, Weight).default({})
});
export type ArchetypeFile = z.infer<typeof ArchetypeFile>;

export interface Archetypes {
	people: PersonArchetype[];
	profiles: ProfileArchetype[];
	squads: Squad[];
	pools: Record<string, Pool>;
	names: Record<string, z.infer<typeof NameList>>;
	apart: [string, string][];
	trades: string[];
	manners: string[];
	kit: string[];
	pack: string[];
	shop: Record<string, number>;
}

/** Put the files together. An id used twice is a mistake. */
export function loadArchetypes(files: ArchetypeFile[]): Archetypes {
	const out: Archetypes = {
		people: [],
		profiles: [],
		squads: [],
		pools: {},
		names: {},
		apart: [],
		trades: [],
		manners: [],
		kit: [],
		pack: [],
		shop: {}
	};
	for (const f of files) {
		out.people.push(...f.people);
		out.profiles.push(...f.profiles);
		out.squads.push(...f.squads);
		out.apart.push(...f.apart);
		out.trades.push(...f.trades);
		out.manners.push(...f.manners);
		out.kit.push(...f.kit);
		out.pack.push(...f.pack);
		Object.assign(out.pools, f.pools);
		Object.assign(out.names, f.names);
		Object.assign(out.shop, f.shop);
	}
	const ids = [...out.people, ...out.profiles].map((a) => a.id);
	const twice = ids.find((id, i) => ids.indexOf(id) !== i);
	if (twice) throw new Error(`Two archetypes are called "${twice}".`);
	return out;
}

export const isPerson = (a: Archetype): a is PersonArchetype => !('profile' in a);
