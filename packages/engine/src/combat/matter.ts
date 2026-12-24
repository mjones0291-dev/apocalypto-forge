/**
 * The attack or the roll being worked through, and what the GM may ask of it. Rounds, Power Points
 * and Bennies are spent as the dice are rolled; what the dice do to anybody waits until it is taken.
 */
import { z } from 'zod';
import type { Arm, Place } from './fighter.ts';
import type { Faces, Plus, Template, TraitRoll } from './roll.ts';

// ---- what is on the table --------------------------------------------------------

/** One attack die, or one creature under a template. */
export interface Shot {
	by: string;
	to: string;
	/** Which roll it belongs to, and which of its dice; none for whoever a template catches. */
	roll: number;
	die?: number;
	tn: number;
	/** What was added to this die for this target. */
	mods: Plus[];
	total: number;
	/** Raises over the target number: a miss is below 0. */
	raises: number;
	/** It missed by the cover alone, and may go through it (SWADE p. 99). */
	cover?: boolean;
	called?: Called;
	/** The weapon aimed at, by its gear entry, rather than whoever holds it. */
	item?: { key: string; name: string };
	drop?: boolean;
	/** The range it was fired at: a shotgun does less damage at each. */
	range?: Range;
	/** No bonus damage on a raise: suppressive fire (SWADE p. 107). */
	plain?: boolean;
	/** Got clear of a template, with the roll that did it. */
	evaded?: string;
	damage?: Damage;
	soak?: Soak;
	done?: string;
}

export interface Damage {
	dice: { sides: number; faces: Faces }[];
	mods: Plus[];
	doubled?: boolean;
	halved?: boolean;
	total: number;
	/** Toughness there with what armor is left after AP. */
	toughness: number;
	armor: number;
	place: Place;
	/** The piece that took it, for Wear; and the plate it struck, for cracks. */
	struck?: string;
	plate?: { key: string; breaks: number };
	/** It can only be Shaken by this: Invulnerability (SWADE p. 177). */
	proof?: boolean;
	/** What the GM said of the hit, to work it out again when an earlier one changes the armor. */
	blow?: Blow;
}
/** What the GM may say of a hit that the sheet does not. */
export interface Blow {
	behind?: boolean;
	/** In place of all the armor there. */
	armor?: number;
	ballistic?: boolean;
	/** Armor from what it goes through (SWADE p. 99). */
	obstacle?: number;
}

export interface Soak {
	total: number;
	removed: number;
	crit?: boolean;
	text: string;
}

export interface AttackMatter {
	kind: 'attack';
	title: string;
	arm: Arm;
	options: AttackOptions;
	rolls: { by: string; roll: TraitRoll; tries: number }[];
	shots: Shot[];
	/** A template: who is under it is still to say. */
	area?: { template: string; aim: Shot; caught: boolean };
	/** Whose roll was a Critical Failure, and has the table still to roll on. */
	mishaps: string[];
	/** A power, and what it cost. */
	cast?: { by: string; cost: number; spent: number; short?: boolean };
	notes: string[];
}

export interface Rolled {
	/** One roll may stand for a group (SWADE p. 89). */
	who: string[];
	trait: string;
	name: string;
	roll: TraitRoll;
	mods: Plus[];
	tn: number;
	total: number;
	raises: number;
	tries: number;
}

export interface CheckMatter {
	kind: 'check';
	title: string;
	as: Purpose;
	rolls: Rolled[];
	/** Each roll's opponent's, where it is opposed. */
	against?: Rolled[];
	/** What the purpose needs to know: see `CheckAsk`. */
	to?: string;
	effect?: 'distracted' | 'vulnerable';
	for?: string[];
	forTrait?: string;
	gear?: string;
	load?: LoadAsk;
	/** Which of the rolls it owes this is. */
	owed?: number;
	/** A power being cast, its cost, and the condition it leaves. */
	cast?: {
		by: string;
		cost: number;
		spent: number;
		/** Cast without enough Power Points. */
		short?: boolean;
		power?: string;
		/** Its targets roll against 4 rather than against the caster. */
		save?: boolean;
		condition?: string;
		turns?: number;
	};
	/** Fear: what the creature's modifier adds to the table. */
	fear?: number;
	notes: string[];
	/** What came of it, once it has been accepted. */
	done?: string;
}

export type Matter = AttackMatter | CheckMatter;

// ---- what the GM asks ---------------------------------------------------------------

const Id = z.string().min(1).max(64);
const Key = z.string().min(1).max(500);
const Words = z.string().trim().min(1).max(120);
const Total = z.number().int().min(1).max(500).nullable();
export const Typed = z.strictObject({
	dice: z.array(Total).max(12).optional(),
	wild: Total.optional()
});
const Extra = z
	.array(z.strictObject({ value: z.number().int().min(-50).max(50), reason: Words }))
	.max(12)
	.default([]);
/** The keys of modifiers switched from how the app had them. */
const Flip = z.array(z.string().max(120)).max(80).default([]);
/** A combatant's Benny, one of the GM's, or a reroll an Edge gives. */
const Payer = z.string().min(1).max(64);

export const RANGES = ['short', 'medium', 'long', 'extreme'] as const;
export type Range = (typeof RANGES)[number];
export const CALLED = ['arm', 'leg', 'hand', 'head', 'face', 'vitals', 'weapon'] as const;
export type Called = (typeof CALLED)[number];

export const Target = z.strictObject({
	id: Id,
	/** How many of the attack's dice go to it. */
	dice: z.number().int().min(1).max(8).default(1),
	range: z.enum(RANGES).default('short'),
	cover: z.number().int().min(-8).max(0).default(0),
	called: z.enum(CALLED).optional(),
	/** Which of its weapons is aimed at, for a Called Shot at one. */
	item: Key.optional(),
	/** The Drop on it (SWADE p. 100). */
	drop: z.boolean().default(false),
	/** It has no weapon in hand (SWADE p. 108). */
	unarmed: z.boolean().default(false),
	/** In place of the target number the rules give. */
	tn: z.number().int().min(1).max(60).optional()
});
export type Target = z.infer<typeof Target>;

const Light = z.number().int().min(-6).max(0).optional();
const tick = z.boolean().default(false);
export const AttackOptions = z.strictObject({
	/** Rate of Fire used in this action. */
	rof: z.number().int().min(1).max(8).default(1),
	burst: tick,
	doubleTap: tick,
	rapidFire: tick,
	frenzy: tick,
	sweep: tick,
	suppress: tick,
	/** A shotgun loaded with slugs, or firing both barrels. */
	slugs: tick,
	barrels: tick,
	/** Actions taken this turn, this one among them. */
	actions: z.number().int().min(1).max(4).default(1),
	otherHand: tick,
	twoWeapons: tick,
	/** Drawn in this same action. */
	draw: tick,
	running: tick,
	/** Moved at all this turn: no Marksman, no Rock and Roll!, and Snapfire's penalty. */
	moved: tick,
	unstable: tick,
	wild: tick,
	aim: tick,
	scope: tick,
	sight: tick,
	/** Fired off a bipod, a tripod or a vehicle's mount. */
	bipod: tick,
	/** Illumination for this attack alone; if not given, the fight's. */
	light: Light,
	/** Firing at someone within reach: against Parry (SWADE p. 104). */
	close: tick,
	/** Firing past someone within reach. */
	engaged: tick,
	/** Foes beyond the first beside the target, less the target's own friends there. */
	gang: z.number().int().min(0).max(8).default(0),
	speed: z.number().int().min(-10).max(0).default(0),
	/** Out of turn, on its own terms: a first strike, a counterattack, a foe withdrawing. */
	free: z.enum(['no', 'first-strike', 'counterattack', 'other']).default('no')
});
export type AttackOptions = z.infer<typeof AttackOptions>;

/** Its actions are counted though the turn has gone on, to somebody its player cannot see. */
const Counted = z.boolean().optional();

export const AttackAsk = z.strictObject({
	type: z.literal('attack'),
	counted: Counted,
	/** Several of a kind attack together, each with its own dice. */
	by: z.array(Id).min(1).max(60),
	arm: Key,
	at: z.array(Target).max(20),
	options: AttackOptions.prefault({}),
	flip: Flip,
	extra: Extra,
	/** For each attacker in turn. */
	typed: z.array(Typed).max(60).optional()
});

const Shots = z.array(z.number().int().min(0).max(999)).min(1).max(200);

const Rounds = z.string().trim().min(1).max(120);
const Mag = z.number().int().min(0).max(49);
/** Loose rounds into the gun, another magazine, or loose rounds into a magazine. */
export const LoadAsk = z.discriminatedUnion('do', [
	z.strictObject({ do: z.literal('reload'), kind: Rounds }),
	z.strictObject({ do: z.literal('swap'), mag: Mag }),
	z.strictObject({ do: z.literal('fill'), mag: Mag, kind: Rounds })
]);
export type LoadAsk = z.infer<typeof LoadAsk>;

export const PURPOSES = [
	'trait',
	'unshake',
	'unstun',
	'bleeding',
	'incapacitated',
	'fear',
	'stun',
	'test',
	'support',
	'grapple',
	'crush',
	'free',
	'push',
	'footing',
	'grip',
	'fumble',
	'stumble',
	'heal',
	'regenerate',
	'unjam',
	'load',
	'patch',
	'cast'
] as const;
export type Purpose = (typeof PURPOSES)[number];

export const CheckAsk = z.strictObject({
	type: z.literal('check'),
	counted: Counted,
	who: z.array(Id).min(1).max(60),
	as: z.enum(PURPOSES).exclude(['cast']),
	/** One roll with a Wild Die for all of them (SWADE p. 89). */
	group: tick,
	/** An attribute or a skill, where the purpose leaves it open. */
	trait: z.string().min(1).max(64).optional(),
	/** The foe in an opposed roll, the patient, or what is feared. */
	to: Id.optional(),
	/** What the foe resists with, when not the linked attribute. */
	resist: z.string().min(1).max(64).optional(),
	effect: z.enum(['distracted', 'vulnerable']).default('distracted'),
	/** Whom a Support roll helps, and with what. */
	for: z.array(Id).max(60).default([]),
	forTrait: z.string().min(1).max(64).optional(),
	/** The jammed gun, the armor being patched, or the weapon it may drop. */
	gear: Key.optional(),
	/** How the gun in `gear` is loaded, on the run. */
	load: LoadAsk.optional(),
	/** Pushing after a run of 2″ or more (SWADE p. 104). */
	ran: tick,
	/** Which of the rolls it owes this is. */
	owed: z.number().int().min(0).max(99).optional(),
	/** The modifier to a Fear check, when no creature gives one. */
	fear: z.number().int().min(-10).max(10).optional(),
	/** Whether it takes an action, where that is not as its purpose has it. */
	act: z.boolean().optional(),
	/** Without a first aid kit. */
	bare: tick,
	light: Light,
	actions: z.number().int().min(1).max(4).default(1),
	flip: Flip,
	extra: Extra,
	typed: z.array(Typed).max(60).optional(),
	typedAgainst: z.array(Typed).max(60).optional()
});

export const CastAsk = z.strictObject({
	type: z.literal('cast'),
	counted: Counted,
	by: Id,
	power: z.string().min(1).max(64),
	/** Power Points spent, its modifiers included, and how many of them it is short by. */
	cost: z.number().int().min(0).max(60),
	short: z.number().int().min(0).max(60).default(0),
	place: z.number().int().min(0).max(5).default(0),
	military: tick,
	actions: z.number().int().min(1).max(4).default(1),
	/** An attack: its targets, and how it does its damage. */
	at: z.array(Target).max(20).default([]),
	damage: z.string().max(40).optional(),
	ap: z.number().int().min(0).max(20).default(0),
	light: Light,
	/** Anything else: who it is on, what to call it, and for how many of their turns. */
	on: z.array(Id).max(60).default([]),
	condition: Words.optional(),
	turns: z.number().int().min(1).max(999).optional(),
	/** Resisted by a Trait of the target's: against the caster's roll, or against 4. */
	resist: z.string().min(1).max(64).optional(),
	save: tick,
	flip: Flip,
	extra: Extra,
	typed: z.array(Typed).max(60).optional(),
	typedAgainst: z.array(Typed).max(60).optional()
});

const D = (n: number) => z.number().int().min(1).max(n).optional();
/** Dice for the tables, by hand. */
export const TableDice = z.strictObject({
	injury: z.number().int().min(2).max(12).optional(),
	part: D(6),
	plate: D(6),
	shield: D(6),
	table: z.number().int().min(1).max(20).optional(),
	second: Typed.optional()
});
export type TableDice = z.infer<typeof TableDice>;

/** What may be asked of the dice, as the browser sends it. */
export const RollAsks = [
	AttackAsk,
	/** Who is under a template, or in the line of suppressive fire. */
	z.strictObject({
		type: z.literal('catch'),
		who: z.array(Id).max(60),
		/** They may dive clear of it (SWADE p. 97). */
		evade: tick,
		typed: z.array(Typed).max(60).optional()
	}),
	z.strictObject({
		type: z.literal('damage'),
		shots: Shots,
		/** The armor where it lands, before AP, in place of what the sheet gives. */
		armor: z.number().int().min(0).max(60).optional(),
		/** Whether ballistic fabric stands in the way. */
		ballistic: z.boolean().optional(),
		behind: tick,
		/** Armor from what it goes through (SWADE p. 99). */
		obstacle: z.number().int().min(0).max(30).optional(),
		/** It counts as the thing that can hurt the target. */
		sure: z.boolean().optional(),
		flip: Flip,
		extra: Extra,
		/** The dice of each, added up, without modifiers. */
		typed: z.array(z.number().int().min(1).max(500).nullable()).max(200).optional()
	}),
	z.strictObject({
		type: z.literal('soak'),
		shot: z.number().int().min(0),
		paidBy: Payer,
		/** Holy Warrior: Power Points into the roll. */
		pp: z.number().int().min(0).max(4).default(0),
		flip: Flip,
		extra: Extra,
		typed: Typed.optional()
	}),
	z.strictObject({ type: z.literal('take'), shots: Shots, typed: TableDice.optional() }),
	/** Let hits go: they were not hits after all. */
	z.strictObject({ type: z.literal('waive'), shots: Shots }),
	/** Another takes the blow: Fanatics (SWADE p. 138). */
	z.strictObject({ type: z.literal('swap'), shot: z.number().int().min(0), to: Id }),
	z.strictObject({
		type: z.literal('reroll'),
		roll: z.number().int().min(0),
		/** The opponent's roll rather than the first one's. */
		against: tick,
		paidBy: Payer,
		typed: Typed.optional()
	}),
	z.strictObject({
		type: z.literal('redamage'),
		shot: z.number().int().min(0),
		paidBy: Payer,
		typed: z.number().int().min(1).max(500).optional()
	}),
	/** A point of Conviction: a d6, which Aces, on a roll or on damage (SWADE p. 136). */
	z.strictObject({
		type: z.literal('conviction'),
		roll: z.number().int().min(0).optional(),
		shot: z.number().int().min(0).optional(),
		typed: z.number().int().min(1).max(500).optional()
	}),
	z.strictObject({ type: z.literal('mishap'), by: Id, typed: TableDice.optional() }),
	CheckAsk,
	CastAsk,
	z.strictObject({ type: z.literal('accept'), typed: TableDice.optional() }),
	z.strictObject({ type: z.literal('close') }),
	/** A Finishing Move: the helpless are dispatched, with no roll (SWADE p. 101). */
	z.strictObject({ type: z.literal('finish'), by: Id, to: Id, arm: Key }),
	/** A roll somebody owes is not called for after all. */
	z.strictObject({ type: z.literal('forgo'), id: Id, owed: z.number().int().min(0).max(99) }),
	z.strictObject({ type: z.literal('unshake'), id: Id, paidBy: Payer }),
	z.strictObject({
		type: z.literal('posture'),
		id: Id,
		posture: z.enum(['defend', 'aim']),
		/** Taken up by its player, for which the whole turn goes (SWADE pp. 97, 99). */
		turn: z.boolean().optional()
	})
] as const;
const RollAsk = z.discriminatedUnion('type', RollAsks);
/** Filled in, as the rules read it; and as the page sends it, with what it leaves out. */
export type RollAsk = z.output<typeof RollAsk>;
export type RollInput = z.input<typeof RollAsk>;
export const readRollAsk = (value: unknown): RollAsk | undefined => {
	const r = RollAsk.safeParse(value);
	return r.success ? r.data : undefined;
};
export type AskOf<T extends RollAsk['type']> = Extract<RollAsk, { type: T }>;

/** Something in it is still to be decided. */
export function unsettled(m: Matter | null): boolean {
	if (!m) return false;
	if (m.kind === 'check') return m.done === undefined && m.as !== 'trait';
	return (
		m.mishaps.length > 0 ||
		Boolean(m.area && m.area.aim.raises >= 0 && !m.area.caught) ||
		m.shots.some((s) => !s.done && s.raises >= 0 && !s.evaded)
	);
}
export type { Template };
