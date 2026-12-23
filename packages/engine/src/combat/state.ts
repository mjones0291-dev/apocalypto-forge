/**
 * What happens to a character in play, kept apart from the sheet: Wounds, conditions, Bennies,
 * rounds and Wear. One sheet may stand for several Extras, each with a state of its own.
 */
import { z } from 'zod';
import type { CharacterDoc } from '../character.ts';
import type { Evaluation } from '../evaluate.ts';
import type { Rules } from '../rules.ts';
import { characterSheet } from '../sheet.ts';
import type { WeaponLine } from '../weapons.ts';

/** The states a combatant is in or not, in the order a page lists them. */
export const FLAGS = [
	'shaken',
	'stunned',
	'distracted',
	'vulnerable',
	'prone',
	'entangled',
	'bound',
	'bleedingOut',
	'incapacitated',
	'dead'
] as const;
export type Flag = (typeof FLAGS)[number];
export const FLAG_NAMES: Record<Flag, string> = {
	shaken: 'Shaken',
	stunned: 'Stunned',
	distracted: 'Distracted',
	vulnerable: 'Vulnerable',
	prone: 'Prone',
	entangled: 'Entangled',
	bound: 'Bound',
	bleedingOut: 'Bleeding Out',
	incapacitated: 'Incapacitated',
	dead: 'Dead'
};

const count = (max: number) => z.number().int().min(0).max(max).default(0);
const flag = z.boolean().default(false);
const words = z.string().trim().min(1).max(120);

/** An injury, or anything else that lasts; `turns` is how many of its own turns it has to run. */
export const Condition = z.object({
	name: words,
	turns: z.number().int().min(1).max(999).optional()
});
export type Condition = z.infer<typeof Condition>;

/** What a gun has in it: how many rounds, and of what kind when not its ordinary ones. */
export const GunState = z.object({
	loaded: z.number().int().min(0).max(9999),
	ammo: words.optional()
});
export type GunState = z.infer<typeof GunState>;

export const PlayState = z.object({
	wounds: count(20),
	/** 1 is Fatigued, 2 Exhausted, 3 Incapacitated (SWADE p. 100). */
	fatigue: count(3),
	shaken: flag,
	stunned: flag,
	distracted: flag,
	vulnerable: flag,
	prone: flag,
	entangled: flag,
	bound: flag,
	bleedingOut: flag,
	incapacitated: flag,
	dead: flag,
	bennies: count(99),
	conviction: count(9),
	powerPoints: count(999),
	injuries: z.array(Condition).max(20).default([]),
	conditions: z.array(Condition).max(30).default([]),
	/** Spare rounds by kind, beside what is loaded; a kind not listed has not been counted. */
	ammo: z.record(words, z.number().int().min(0).max(99999)).default({}),
	/** By the gun's key in the gearbox; a gun not listed is full. */
	guns: z.record(z.string().max(500), GunState).default({}),
	/** By gear entry; one not listed is as the gear list has it. */
	wear: z.record(z.string().max(500), z.number().int().min(0).max(10)).default({}),
	/** Plates that have broken: a piece of armor's key, and that key with "|back" for its other plate. */
	plates: z.array(z.string().max(500)).max(20).default([]),
	/** What is wrong with a weapon, by its magazine's key or its gear entry. */
	faults: z
		.record(z.string().max(500), z.enum(['jammed', 'stuck', 'broken', 'dropped']))
		.default({})
});
export type PlayState = z.infer<typeof PlayState>;

/** Changes to a state. An entry of `ammo`, `guns` or `wear` set to null is taken out. */
export const StatePatch = z
	.strictObject({
		...Object.fromEntries(FLAGS.map((f) => [f, z.boolean()])),
		wounds: z.number().int().min(0).max(99),
		fatigue: z.number().int().min(0).max(3),
		bennies: z.number().int().min(0).max(99),
		conviction: z.number().int().min(0).max(9),
		powerPoints: z.number().int().min(0).max(999),
		injuries: z.array(Condition).max(20),
		conditions: z.array(Condition).max(30),
		ammo: z.record(words, z.number().int().min(0).max(99999).nullable()),
		guns: z.record(z.string().max(500), GunState.nullable()),
		wear: z.record(z.string().max(500), z.number().int().min(0).max(10).nullable()),
		plates: z.array(z.string().max(500)).max(20),
		faults: z.record(
			z.string().max(500),
			z.enum(['jammed', 'stuck', 'broken', 'dropped']).nullable()
		)
	})
	.partial();
export type Fault = PlayState['faults'][string];
/** What is wrong with a weapon, in words. A gun that is stuck needs a Repair roll (Section 7). */
export const FAULT_NAMES: Record<Fault, string> = {
	jammed: 'jammed',
	stuck: 'jammed fast, needs a Repair roll',
	broken: 'broken',
	dropped: 'dropped'
};

export type StatePatch = Partial<Omit<PlayState, 'ammo' | 'guns' | 'wear' | 'faults'>> & {
	faults?: Record<string, Fault | null>;
	ammo?: Record<string, number | null>;
	guns?: Record<string, GunState | null>;
	wear?: Record<string, number | null>;
};

// ---- what the sheet gives to start from ---------------------------------------

export interface Gun {
	key: string;
	name: string;
	/** Rounds in a full magazine. */
	capacity: number;
	/** The kind of round it takes: its caliber, or its own name for one of its own. */
	ammo: string;
}

export interface Gearbox {
	guns: Gun[];
	/** Everything with a Wear box; `start` is the Wear the gear list states. */
	wear: { key: string; name: string; start?: number }[];
	/** Rounds the gear list counts out. */
	spare: Record<string, number>;
}

/** What a character's play state is measured against. A fight keeps a copy. */
export interface PlayProfile {
	name: string;
	kind: CharacterDoc['kind'];
	wildCard: boolean;
	pace: string;
	parry: string;
	toughness: string;
	/** Wounds it can have before the next Incapacitates it. */
	maxWounds: number;
	bennies: number;
	powerPoints: number;
	/** Extra Action Cards from Level Headed (SWADE p. 43). */
	extraCards: number;
	quick: boolean;
	hesitant: boolean;
	/** Cards a Tactician has to give away each round (SWADE p. 45). */
	tactician: number;
	/** Wound penalties ignored: Nerves of Steel (SWADE p. 43). */
	nerves: number;
	/** Wound or Fatigue penalties an implant offsets (SFC p. 116). */
	ease?: number;
	/** Tenderfoot: a Wound hurts it 1 more (DLWW p. 16). */
	tender?: boolean;
	gear: Gearbox;
}

const WEAR = /\s*\(Wear (\d+)\)/;
/** A gear entry without its Wear, which is what its state is kept under. */
export const gearKey = (entry: string) => entry.replace(WEAR, '').trim();
const wearOf = (entry: string) => {
	const n = WEAR.exec(entry)?.[1];
	return n === undefined ? undefined : Number(n);
};

/** "5.56mm belt" and "5.56mm" are the same rounds; "12-gauge pump" takes 12-gauge. */
const roundName = (caliber: string) =>
	caliber
		.replace(/\s*\(.*\)$/, '')
		.replace(/ (?:belt|drum|pump)$/, '')
		.trim();

const capacityOf = (w: WeaponLine) => Number(/^\d+/.exec(w.shots ?? '')?.[0] ?? 0);
const ROUNDS = /\((\d+) (?:rounds|shells|slugs|arrows|bolts)\)/;

export function gearbox(doc: CharacterDoc, weapons: readonly WeaponLine[]): Gearbox {
	const guns: Gun[] = [];
	const spare: Record<string, number> = {};
	for (const w of weapons) {
		const capacity = capacityOf(w);
		if (!capacity || !doc.gear.includes(w.from)) continue;
		// Two kinds of shell are two lines on the sheet and one magazine.
		const name = w.gun ?? w.name;
		const key = `${gearKey(w.from)}|${name}`;
		if (guns.some((g) => g.key === key)) continue;
		const ammo = w.caliber ? roundName(w.caliber) : `${name} rounds`;
		// "(40 rounds)" after a rifle's name is what it was issued with; a launcher's are its own.
		const issued = guns.some((g) => g.key.startsWith(`${gearKey(w.from)}|`))
			? undefined
			: ROUNDS.exec(w.from)?.[1];
		if (issued) spare[ammo] = (spare[ammo] ?? 0) + Number(issued);
		guns.push({ key, name, capacity, ammo });
	}
	const wear: Gearbox['wear'] = [];
	const armed = new Set(weapons.map((w) => w.from));
	for (const entry of doc.gear) {
		const start = wearOf(entry);
		const key = gearKey(entry);
		if ((!armed.has(entry) && start === undefined) || wear.some((x) => x.key === key)) continue;
		wear.push({ key, name: key, ...(start === undefined ? {} : { start }) });
	}
	return { guns, wear, spare };
}

export function playProfile(doc: CharacterDoc, ev: Evaluation, rules: Rules): PlayProfile {
	const s = characterSheet(doc, ev, rules);
	const edge = (id: string) => ev.state.edges.some((e) => e.id === id);
	const able = (id: string) => ev.state.abilities.some((a) => 'id' in a && a.id === id);
	const tough = able('construct') || able('undead') || able('elemental') || edge('harrowed');
	const ease = ev.state.augmentations.filter((a) => a.id === 'pain-editor').length;
	const box = gearbox(doc, s.weapons);
	return {
		name: s.name,
		kind: s.kind,
		wildCard: s.wildCard,
		pace: s.pace,
		parry: s.parry,
		toughness: s.toughness,
		maxWounds: s.wounds,
		bennies: s.bennies,
		powerPoints: s.arcane?.powerPoints ?? 0,
		extraCards: edge('improved-level-headed') ? 2 : edge('level-headed') ? 1 : 0,
		quick: edge('quick'),
		hesitant: ev.state.hindrances.some((h) => h.id === 'hesitant'),
		tactician: edge('master-tactician') ? 2 : edge('tactician') ? 1 : 0,
		nerves:
			(edge('improved-nerves-of-steel') ? 2 : edge('nerves-of-steel') ? 1 : 0) + (tough ? 1 : 0),
		...(ease ? { ease } : {}),
		...(ev.state.hindrances.some((h) => h.id === 'tenderfoot') ? { tender: true } : {}),
		gear: {
			...box,
			wear: [
				...box.wear,
				...s.armor.map((a) => ({ key: `worn:${a.name}`, name: a.name })).filter(unique)
			]
		}
	};
}
const unique = (x: { key: string }, i: number, all: { key: string }[]) =>
	all.findIndex((y) => y.key === x.key) === i;

/** Unhurt, with full magazines and a session's Bennies. */
export function freshState(p: PlayProfile): PlayState {
	return PlayState.parse({
		bennies: p.bennies,
		powerPoints: p.powerPoints,
		// What an NPC carries spare is not counted unless the GM counts it.
		ammo: p.kind === 'pc' ? { ...p.gear.spare } : {}
	});
}

// ---- reading a state ----------------------------------------------------------

export const loadedIn = (s: PlayState, g: Gun): GunState => s.guns[g.key] ?? { loaded: g.capacity };
export const wearNow = (s: PlayState, w: Gearbox['wear'][number]): number | undefined =>
	s.wear[w.key] ?? w.start;

/** Stunned, Entangled and Bound are Distracted as well (SWADE pp. 98, 106). */
export const isDistracted = (s: PlayState) => s.distracted || s.stunned || s.entangled || s.bound;
export const isVulnerable = (s: PlayState) => s.vulnerable || s.bound;

/** What Wounds and Fatigue take from every Trait roll, 0 or less (SWADE pp. 95, 100). */
export function painOf(s: PlayState, p: PlayProfile): { wounds: number; fatigue: number } {
	const hurt = s.wounds + (s.wounds && p.tender ? 1 : 0);
	const wounds = Math.max(0, Math.min(3, hurt) - p.nerves);
	const eased = Math.min(wounds, p.ease ?? 0);
	const fatigue = Math.max(0, Math.min(2, s.fatigue) - ((p.ease ?? 0) - eased));
	return { wounds: 0 - (wounds - eased), fatigue: 0 - fatigue };
}
/** What Wounds, Fatigue and being Distracted take from every Trait roll. */
export function traitPenalty(s: PlayState, p: PlayProfile): number {
	const pain = painOf(s, p);
	return 0 + pain.wounds + pain.fatigue - (isDistracted(s) ? 2 : 0);
}

/** Out of the fight: an Extra that is down, or anyone dead. A Wild Card that is down may get up. */
export const isOut = (s: PlayState, p: PlayProfile) => s.dead || (s.incapacitated && !p.wildCard);

/** The rolls that come first on its turn. */
export function startOfTurn(s: PlayState): string[] {
	const out: string[] = [];
	if (s.dead) return out;
	if (s.bleedingOut) out.push('Bleeding Out: Vigor roll, or dies (SWADE p. 95)');
	if (s.incapacitated) return out;
	if (s.stunned) out.push('Stunned: Vigor roll to recover (SWADE p. 106)');
	if (s.shaken) out.push('Shaken: Spirit roll to recover (SWADE p. 94)');
	return out;
}

/** State kept for gear the sheet no longer lists, for the GM to move or drop. */
export function strayGear(s: PlayState, p: PlayProfile): { guns: string[]; wear: string[] } {
	return {
		guns: Object.keys(s.guns).filter((k) => !p.gear.guns.some((g) => g.key === k)),
		wear: Object.keys(s.wear).filter((k) => !p.gear.wear.some((w) => w.key === k))
	};
}

// ---- changing a state -----------------------------------------------------------

function mergeInto<T>(have: Record<string, T>, change: Record<string, T | null> | undefined) {
	const out = { ...have };
	for (const [k, v] of Object.entries(change ?? {})) {
		if (v === null) delete out[k];
		else out[k] = v;
	}
	return out;
}

/**
 * A state as this sheet can have it. A sheet may go down after the state was saved, when an Edge
 * is taken off: Wounds and Power Points come down to what it allows. Bennies may pass the number a
 * session starts with, so they stay.
 */
export function fitState(s: PlayState, p: PlayProfile): PlayState {
	return {
		...s,
		wounds: Math.min(s.wounds, p.maxWounds),
		powerPoints: Math.min(s.powerPoints, p.powerPoints)
	};
}

/** The state with changes made to it, and what follows from them by the rules. */
export function changeState(s: PlayState, patch: StatePatch, p: PlayProfile): PlayState {
	const { ammo, guns, wear, faults, ...plain } = patch;
	const next: PlayState = {
		...fitState(s, p),
		...plain,
		ammo: mergeInto(s.ammo, ammo),
		guns: mergeInto(s.guns, guns),
		wear: mergeInto(s.wear, wear),
		faults: mergeInto(s.faults, faults)
	};
	// One Wound more than it can take Incapacitates it instead (SWADE p. 95).
	if (next.wounds > p.maxWounds) next.incapacitated = true;
	if (next.fatigue === 3 && s.fatigue !== 3) next.incapacitated = true;
	if (next.stunned && !s.stunned) next.prone = patch.prone ?? true;
	if (next.dead) next.bleedingOut = false;
	return PlayState.parse(fitState(next, p));
}

/** Fire rounds: as many as there are. */
export function fire(s: PlayState, g: Gun, rounds: number): StatePatch {
	const have = loadedIn(s, g);
	return { guns: { [g.key]: { ...have, loaded: Math.max(0, have.loaded - rounds) } } };
}

/**
 * Fill the magazine, from the spare rounds when they have been counted. Changing to another kind
 * of round puts back what was loaded.
 */
export function reload(s: PlayState, g: Gun, kind: string = loadedIn(s, g).ammo ?? g.ammo) {
	const have = loadedIn(s, g);
	const old = have.ammo ?? g.ammo;
	const ammo: Record<string, number> = {};
	let loaded = have.loaded;
	if (old !== kind) {
		if (s.ammo[old] !== undefined) ammo[old] = s.ammo[old] + loaded;
		loaded = 0;
	}
	const spare = s.ammo[kind];
	const take = Math.min(Math.max(0, g.capacity - loaded), spare ?? Infinity);
	if (spare !== undefined) ammo[kind] = spare - take;
	const patch: StatePatch = {
		guns: { [g.key]: { loaded: loaded + take, ...(kind === g.ammo ? {} : { ammo: kind }) } },
		ammo
	};
	return patch;
}

/** After a fight: what lasts only from turn to turn is over. */
export function calm(s: PlayState): PlayState {
	return {
		...s,
		shaken: false,
		stunned: false,
		distracted: false,
		vulnerable: false,
		prone: false,
		entangled: false,
		bound: false,
		conditions: s.conditions.filter((c) => c.turns === undefined),
		// What was dropped is picked up again; a jam and a break stay until someone sees to them.
		faults: Object.fromEntries(Object.entries(s.faults).filter(([, v]) => v !== 'dropped'))
	};
}

const named = (c: Condition) =>
	c.turns ? `${c.name} (${c.turns} ${c.turns === 1 ? 'turn' : 'turns'})` : c.name;

/** "M4 jammed": a fault or a plate's key as a name. */
/** What a gear key is called: the weapon or the entry on the gear list. */
export const gearName = (key: string) =>
	key
		.replace(/^worn:/, '')
		.split('|')
		.at(-1)!;
/** Which of a vest's plates this is. */
export const plateName = (key: string) =>
	`${gearName(key.replace(/\|back$/, ''))}, ${key.endsWith('|back') ? 'back' : 'front'} plate`;

/** How a character stands, a line for each thing: nothing at all when it is as good as new. */
export function standing(s: PlayState, p: PlayProfile): string[] {
	const out: string[] = [];
	const flags = FLAGS.filter((f) => s[f]).map((f) => FLAG_NAMES[f]);
	if (flags.length) out.push(flags.join(', '));
	const penalty = traitPenalty(s, p);
	if (penalty) out.push(`Trait rolls \u2212${-penalty}`);
	if (s.injuries.length) out.push(`Injuries: ${s.injuries.map(named).join('; ')}`);
	if (s.conditions.length) out.push(s.conditions.map(named).join('; '));
	for (const g of p.gear.guns) {
		const now = loadedIn(s, g);
		if (now.loaded !== g.capacity || now.ammo)
			out.push(
				`${g.name}: ${now.loaded} of ${g.capacity} loaded${now.ammo ? `, ${now.ammo}` : ''}`
			);
	}
	for (const [k, v] of Object.entries(s.faults)) out.push(`${gearName(k)}: ${FAULT_NAMES[v]}`);
	for (const k of s.plates) out.push(`${plateName(k)} ruined`);
	const spare = Object.entries(s.ammo).map(([k, n]) => `${n} ${k}`);
	if (spare.length) out.push(`Spare: ${spare.join(', ')}`);
	for (const w of p.gear.wear)
		if (s.wear[w.key] !== undefined && s.wear[w.key] !== w.start)
			out.push(`${w.name}: Wear ${s.wear[w.key]}`);
	return out;
}

/** What changed, in words: "Wounds 0 to 2; Shaken; M4 carbine 27 loaded". */
export function describeChange(a: PlayState, b: PlayState, p: PlayProfile): string {
	const out: string[] = [];
	const number = (name: string, x: number, y: number) => {
		if (x !== y) out.push(`${name} ${x} to ${y}`);
	};
	number('Wounds', a.wounds, b.wounds);
	number('Fatigue', a.fatigue, b.fatigue);
	for (const f of FLAGS)
		if (a[f] !== b[f]) out.push(b[f] ? FLAG_NAMES[f] : `no longer ${FLAG_NAMES[f]}`);
	number('Bennies', a.bennies, b.bennies);
	number('Conviction', a.conviction, b.conviction);
	number('Power Points', a.powerPoints, b.powerPoints);
	for (const key of ['injuries', 'conditions'] as const) {
		const was = a[key].map((c) => c.name);
		const is = b[key].map((c) => c.name);
		for (const c of b[key]) if (!was.includes(c.name)) out.push(named(c));
		for (const n of was) if (!is.includes(n)) out.push(`${n} ends`);
	}
	for (const k of new Set([...Object.keys(a.guns), ...Object.keys(b.guns)])) {
		const g = p.gear.guns.find((x) => x.key === k);
		const name = g?.name ?? k.split('|').at(-1)!;
		if (!g && !b.guns[k]) {
			out.push(`${name} no longer tracked`);
			continue;
		}
		const full: GunState = { loaded: g?.capacity ?? 0 };
		const [x, y] = [a.guns[k] ?? full, b.guns[k] ?? full];
		if (x.loaded !== y.loaded || x.ammo !== y.ammo)
			out.push(`${name} has ${y.loaded} loaded${y.ammo ? ` (${y.ammo})` : ''}`);
	}
	for (const k of new Set([...Object.keys(a.ammo), ...Object.keys(b.ammo)]))
		if (a.ammo[k] !== b.ammo[k])
			out.push(b.ammo[k] === undefined ? `${k} not counted` : `${b.ammo[k]} spare ${k}`);
	for (const k of new Set([...Object.keys(a.wear), ...Object.keys(b.wear)])) {
		if (a.wear[k] === b.wear[k]) continue;
		const w = p.gear.wear.find((x) => x.key === k);
		if (!w && b.wear[k] === undefined) {
			out.push(`${k.replace(/^worn:/, '')} no longer tracked`);
			continue;
		}
		out.push(
			`${w?.name ?? k.replace(/^worn:/, '')} at Wear ${b.wear[k] ?? w?.start ?? 'as listed'}`
		);
	}
	for (const k of new Set([...Object.keys(a.faults), ...Object.keys(b.faults)]))
		if (a.faults[k] !== b.faults[k])
			out.push(
				b.faults[k] ? `${gearName(k)} ${FAULT_NAMES[b.faults[k]]}` : `${gearName(k)} back in use`
			);
	for (const k of b.plates) if (!a.plates.includes(k)) out.push(`${plateName(k)} ruined`);
	for (const k of a.plates) if (!b.plates.includes(k)) out.push(`${plateName(k)} replaced`);
	return out.join('; ');
}
