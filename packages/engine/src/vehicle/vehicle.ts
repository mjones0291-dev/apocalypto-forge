/**
 * The vehicle document: a design made from a bare frame. Like a character's, it records choices
 * only, and `evaluateVehicle` works out every number. The GM's own notes are not in it, since the
 * whole document goes to its owner.
 */
import { VehicleArea } from '@sw-char/data';
import { z } from 'zod';
import { Approval } from '../character.ts';

const Id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'ids are kebab-case');
const count = (most: number) => z.number().int().min(0).max(most);
const pounds = z.number().min(0).max(10_000_000);

export const VehicleModEntry = z.strictObject({
	id: Id,
	count: z.number().int().min(1).max(50).default(1),
	/** What it names: a Professional Bay's skill. */
	text: z.string().trim().max(80).optional()
});

/** How a weapon is mounted. All but `fixed` take the same slots, so the rest is a label. */
export const VehicleMount = z.enum(['turret', 'pintle', 'remote', 'fixed']);

export const VehicleWeaponEntry = z.strictObject({
	id: Id,
	/** Barrels fired as one (SFC p. 45). */
	linked: z.number().int().min(1).max(4).default(1),
	mount: VehicleMount.default('turret'),
	/** Where it is: "roof", "one door". */
	place: z.string().trim().max(80).optional(),
	/** Further loads aboard, at a slot each. */
	reloads: count(50).default(0)
});

/** Something no table lists, at the slots the GM agrees to. */
export const VehicleEquipment = z.strictObject({
	name: z.string().trim().min(1).max(80),
	slots: count(80)
});

/** A battery by its weight or by what it holds. The other figure follows, so nobody can claim both. */
export const Battery = z.union([
	z.strictObject({ lb: pounds }),
	z.strictObject({ kwh: z.number().min(0).max(1_000_000) })
]);

const gallons = z.number().min(0).max(1_000_000);
/** What the range is worked out from. A figure of 0 is one not known yet, and gives no range. */
export const VehiclePower = z.discriminatedUnion('by', [
	z.strictObject({
		by: z.literal('day'),
		gallons,
		gallonsPerDay: z.number().min(0).max(100_000),
		/** Miles in a day's travel, on roads and across country. */
		roadMiles: z.number().min(0).max(5000),
		countryMiles: z.number().min(0).max(5000)
	}),
	z.strictObject({
		by: z.literal('energy'),
		gallons,
		battery: Battery.optional(),
		/** Power needed to cruise. */
		cruiseKw: z.number().min(0).max(1_000_000),
		/** Cruising speed; the top speed if left out. */
		mph: z.number().positive().max(5000).optional()
	})
]);

/** A figure the GM keeps against the rules. */
export const VehicleOverride = z.strictObject({
	stat: z.enum(['handling', 'speedRating', 'toughness', 'armor', 'wounds', 'places']),
	value: z.number().int().min(-20).max(1000),
	reason: z.string().max(300)
});

export const VehicleDoc = z.strictObject({
	schema: z.literal(1),
	ruleset: z.string(),
	name: z.string().trim().min(1).max(120),
	size: z.number().int().min(1).max(20),
	/** The first form of locomotion comes with the frame; each other takes slots. */
	locomotion: z.array(Id).min(1).max(4),
	mods: z.array(VehicleModEntry).max(60).default([]),
	weapons: z.array(VehicleWeaponEntry).max(40).default([]),
	equipment: z.array(VehicleEquipment).max(20).default([]),
	/** Slots set aside for what changes from journey to journey. */
	loadSlots: count(80).default(0),
	/** The loads this design can take, which the GM agrees to with the design. */
	loadOptions: z.array(Id).max(40).default([]),
	/** What is aboard now: at most one for each load slot. */
	loads: z.array(Id).max(80).default([]),
	crew: z
		.strictObject({ operators: count(1000), passengers: count(5000) })
		.default({ operators: 1, passengers: 0 }),
	/** Who built it: only they have the parts for its advanced areas. */
	maker: z.string().trim().max(80).optional(),
	/** Where its maker is ahead of ordinary technology. The GM's to set. */
	advanced: z.array(VehicleArea).max(VehicleArea.options.length).default([]),
	/** All the areas its designer asks for, until the GM agrees or refuses. */
	advancedAsked: z.array(VehicleArea).max(VehicleArea.options.length).optional(),
	/** Chosen from the reference's Section 9 table. */
	mv: z.number().min(0).max(1000).optional(),
	dimensions: z.string().max(300).optional(),
	/** Everything aboard but fuel and batteries, whose weight follows from `power`. */
	weights: z
		.array(z.strictObject({ item: z.string().trim().min(1).max(120), lb: pounds }))
		.max(60)
		.default([]),
	power: VehiclePower.optional(),
	concept: z.string().max(2000).optional(),
	appearance: z.string().max(5000).optional(),
	notes: z.string().max(10000).optional(),
	approvals: z.array(Approval).default([]),
	overrides: z.array(VehicleOverride).default([])
});

export type VehicleDoc = z.infer<typeof VehicleDoc>;
export type VehicleInput = z.input<typeof VehicleDoc>;
export type VehicleModEntry = z.infer<typeof VehicleModEntry>;
export type VehicleWeaponEntry = z.infer<typeof VehicleWeaponEntry>;
export type VehiclePower = z.infer<typeof VehiclePower>;
export type Battery = z.infer<typeof Battery>;
export type VehicleOverride = z.infer<typeof VehicleOverride>;
