/**
 * Bestiary profiles: ready-made NPCs and creatures to start from. A profile gives a whole sheet, or
 * what changes on another profile's ("as the regular, with Strength d8").
 */
import { z } from 'zod';
import {
	AbilityEntry,
	ArmorRef,
	Attributes,
	AugmentationEntry,
	CharacterDoc,
	EdgeEntry,
	HindranceEntry,
	Override,
	SheetBuild,
	SkillEntry
} from './character.ts';

const Id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'ids are kebab-case');

/**
 * A sheet, or changes to one. Lists are added to what was there; `drop` takes entries out first.
 */
export const ProfileChange = z.strictObject({
	kind: z.enum(['npc', 'monster']).optional(),
	wildCard: z.boolean().optional(),
	advances: z.number().int().nonnegative().optional(),
	attributes: Attributes.partial().optional(),
	attributeBonus: SheetBuild.shape.attributeBonus,
	animal: z.boolean().optional(),
	pace: SheetBuild.shape.pace,
	runningDie: SheetBuild.shape.runningDie,
	/** A skill already there is replaced. */
	skills: z.array(SkillEntry).optional(),
	hindrances: z.array(HindranceEntry).optional(),
	edges: z.array(EdgeEntry).optional(),
	/** One of the ruleset's abilities already there is replaced, in its place. */
	abilities: z.array(AbilityEntry).optional(),
	augmentations: z.array(AugmentationEntry).optional(),
	/** Skill, Hindrance, Edge or ability ids to take out, or the name of an ability of the GM's. */
	drop: z.array(z.string()).optional(),
	/** These replace what was there. */
	worn: z
		.strictObject({
			armor: z.array(ArmorRef).default([]),
			shield: Id.optional(),
			top: z.array(z.string()).optional()
		})
		.optional(),
	gear: z.array(z.string()).optional(),
	overrides: z.array(Override).optional(),
	source: z.string().optional(),
	notes: z.string().optional()
});
export type ProfileChange = z.infer<typeof ProfileChange>;

const Printed = z.strictObject({
	pace: z.number(),
	parry: z.number(),
	toughness: z.string(),
	fear: z.number().optional(),
	runningDie: z.string().optional()
});

export const Profile = z
	.strictObject({
		id: Id,
		name: z.string().trim().min(1).max(120),
		/** The profile this one changes, listed before it. */
		from: Id.optional(),
		sheet: ProfileChange,
		/** What the source prints, for the tests: it is never what the engine works out. */
		printed: Printed.partial().optional(),
		/** Where the source and the rules disagree, and what the rules give. */
		differs: z.partialRecord(Printed.keyof(), z.union([z.string(), z.number()])).optional(),
		/** The rule breaks an NPC's sheet shows, by code, for the tests. */
		warnings: z.array(z.string()).default([]),
		/** The one-paragraph form as the source prints it, where a test holds it to the letter. */
		compact: z.string().optional()
	})
	.refine((p) => p.from || Attributes.safeParse(p.sheet.attributes).success, {
		message: 'a profile that changes no other gives all five attributes'
	});

export const ProfileFile = z.strictObject({
	group: z.string(),
	order: z.number(),
	profiles: z.array(Profile)
});
export type ProfileFile = z.infer<typeof ProfileFile>;

export interface ResolvedProfile {
	id: string;
	name: string;
	group: string;
	doc: CharacterDoc;
	profile: z.infer<typeof Profile>;
}

const merge = <T>(
	list: readonly T[],
	add: readonly T[] | undefined,
	key: (x: T) => string
): T[] => {
	const out = [...list];
	for (const x of add ?? []) {
		const i = out.findIndex((o) => key(o) === key(x));
		if (i >= 0) out[i] = x;
		else out.push(x);
	}
	return out;
};
const abilityKey = (a: AbilityEntry) =>
	'id' in a ? (a.text ? `${a.id}:${a.text}` : a.id) : `name:${a.name}`;

/** Apply changes to a finished sheet. A ledger has no such shortcut: it takes Advances. */
export function applyChange(doc: CharacterDoc, change: ProfileChange): CharacterDoc {
	if (doc.build.mode !== 'sheet') throw new Error('Only a finished sheet takes a profile change.');
	const drop = new Set(change.drop);
	const keep = <T extends { id: string }>(list: readonly T[]) =>
		list.filter((x) => !drop.has(x.id));
	const b = doc.build;
	const build: SheetBuild = {
		...b,
		...(change.advances !== undefined ? { advances: change.advances } : {}),
		attributes: { ...b.attributes, ...change.attributes },
		...(change.animal !== undefined ? { animal: change.animal } : {}),
		...(change.pace !== undefined ? { pace: change.pace } : {}),
		...(change.runningDie ? { runningDie: change.runningDie } : {}),
		skills: merge(keep(b.skills), change.skills, (s) => s.id),
		hindrances: merge(keep(b.hindrances), change.hindrances, (h) => h.id),
		// An Edge may be taken more than once, so these are only added.
		edges: [...keep(b.edges), ...(change.edges ?? [])]
	};
	// An attribute given a new die loses the old one's bonus.
	const bonus = Object.fromEntries(
		Object.entries(b.attributeBonus ?? {}).filter(([a]) => !(a in (change.attributes ?? {})))
	);
	const bonuses = { ...bonus, ...change.attributeBonus };
	if (Object.keys(bonuses).length) build.attributeBonus = bonuses;
	else delete build.attributeBonus;

	const abilities = merge(
		(doc.abilities ?? []).filter((a) => !drop.has('id' in a ? a.id : a.name)),
		change.abilities,
		abilityKey
	);
	const out: CharacterDoc = {
		...doc,
		build,
		augmentations: [...doc.augmentations, ...(change.augmentations ?? [])],
		...(change.kind ? { kind: change.kind } : {}),
		...(change.wildCard !== undefined ? { wildCard: change.wildCard } : {}),
		...(change.worn ? { worn: change.worn } : {}),
		...(change.gear ? { gear: change.gear } : {}),
		...(change.overrides ? { overrides: change.overrides } : {}),
		...(change.source ? { source: change.source } : {}),
		...(change.notes ? { notes: change.notes } : {})
	};
	if (abilities.length) out.abilities = abilities;
	else delete out.abilities;
	return CharacterDoc.parse(out);
}

/** An empty sheet to fill in: a creature's, or an NPC's. */
export function blankSheet(
	name: string,
	ruleset: string,
	kind: 'npc' | 'monster' = 'monster'
): CharacterDoc {
	return CharacterDoc.parse({
		schema: 1,
		ruleset,
		name,
		kind,
		wildCard: false,
		build: {
			mode: 'sheet',
			advances: 0,
			attributes: { agility: 6, smarts: 6, spirit: 6, strength: 6, vigor: 6 },
			skills: []
		}
	});
}

/** Every profile in the files, in order, with its changes applied. */
export function resolveProfiles(files: ProfileFile[], ruleset: string): ResolvedProfile[] {
	const out = new Map<string, ResolvedProfile>();
	for (const f of [...files].sort((a, b) => a.order - b.order)) {
		for (const p of f.profiles) {
			if (out.has(p.id)) throw new Error(`Two profiles are called "${p.id}".`);
			const base = p.from ? out.get(p.from)?.doc : blankSheet(p.name, ruleset);
			if (!base) throw new Error(`Profile "${p.id}" changes "${p.from}", which is not above it.`);
			const doc = applyChange({ ...base, name: p.name }, p.sheet);
			out.set(p.id, { id: p.id, name: p.name, group: f.group, doc, profile: p });
		}
	}
	return [...out.values()];
}
