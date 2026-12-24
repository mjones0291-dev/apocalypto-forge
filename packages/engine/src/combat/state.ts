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
import { ammoOf, countsIn, gearNow, withoutRounds } from './rounds.ts';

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
	/** Loose rounds by kind, in no gun or magazine; a kind not listed has not been counted. */
	ammo: z.record(words, z.number().int().min(0).max(99999)).default({}),
	/** By the gun's key in the gearbox; a gun not listed is full. */
	guns: z.record(z.string().max(500), GunState).default({}),
	/** The magazines a gun has beside the one in it, by the gun's key. */
	mags: z.record(z.string().max(500), z.array(GunState).max(50)).default({}),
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

/** Changes to a state. An entry of `ammo`, `guns`, `mags` or `wear` set to null is taken out. */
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
		mags: z.record(z.string().max(500), z.array(GunState).max(50).nullable()),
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

export type StatePatch = Partial<Omit<PlayState, 'ammo' | 'guns' | 'mags' | 'wear' | 'faults'>> & {
	faults?: Record<string, Fault | null>;
	ammo?: Record<string, number | null>;
	guns?: Record<string, GunState | null>;
	mags?: Record<string, GunState[] | null>;
	wear?: Record<string, number | null>;
};

// ---- what the sheet gives to start from ---------------------------------------

export interface Gun {
	key: string;
	name: string;
	/** Rounds in a full magazine. */
	capacity: number;
	/** It takes magazines, or a belt or drum; any other gun is loaded with loose rounds. */
	mag?: true;
	/** Actions to load it, where that is not one: a belt, or powder and ball. */
	load?: number;
	/** Its loading system is not one the character has learned: one more action (Section 4). */
	foreign?: true;
	/** Loose rounds take a minute: a cap-and-ball cylinder. Changing it is one action. */
	slow?: true;
	/** The kind of round it takes: its caliber, or its own name for one of its own. */
	ammo: string;
}

export interface Gearbox {
	guns: Gun[];
	/** Everything with a Wear box; `start` is the Wear the gear list states. */
	wear: { key: string; name: string; start?: number }[];
	/** Rounds the gear list counts out, by kind: all there are, those in the magazines included. */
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

/** The key of the gun a weapon line fires from. */
export const gunKey = (w: WeaponLine) => `${gearKey(w.from)}|${w.gun ?? w.name}`;

const WEAR = /\s*\(Wear (\d+)\)/;
/** A gear entry without its Wear, which is what its state is kept under. */
export const gearKey = (entry: string) => entry.replace(WEAR, '').trim();
const wearOf = (entry: string) => {
	const n = WEAR.exec(entry)?.[1];
	return n === undefined ? undefined : Number(n);
};

/** Section 8: a cap-and-ball revolver's cylinder. */
const isSlow = (w: WeaponLine) => w.spec === 'shooting/pistol/muzzle-loading' && capacityOf(w) > 1;
/** "Reload 3"; and a belt takes 2, but a machine gun fed from magazines 1 (SWADE p. 75). */
function loadOf(w: WeaponLine, capacity: number): number {
	const said = /\bReload (\d+)/.exec(w.notes ?? '')?.[1];
	return said ? Number(said) : w.mounted !== undefined && capacity >= 50 ? 2 : 1;
}
/** Section 4: self-loading guns are fed from magazines, clips or belts; a launcher is not. */
const takesMags = (w: WeaponLine, capacity: number) =>
	isSlow(w) ||
	/\/self-loading$/.test(w.spec ?? '') ||
	(w.spec === 'shooting/support' && capacity > 2);
const capacityOf = (w: WeaponLine) => Number(/^\d+/.exec(w.shots ?? '')?.[0] ?? 0);

export function gearbox(doc: CharacterDoc, weapons: readonly WeaponLine[], rules: Rules): Gearbox {
	const guns: Gun[] = [];
	for (const w of weapons) {
		const capacity = capacityOf(w);
		if (!capacity || !doc.gear.includes(w.from)) continue;
		// Two kinds of shell are two lines on the sheet and one magazine.
		const name = w.gun ?? w.name;
		const key = gunKey(w);
		if (guns.some((g) => g.key === key)) continue;
		guns.push({
			key,
			name,
			capacity,
			...(takesMags(w, capacity) ? { mag: true } : {}),
			...(loadOf(w, capacity) > 1 ? { load: loadOf(w, capacity) } : {}),
			...(w.foreign ? { foreign: true } : {}),
			...(isSlow(w) ? { slow: true } : {}),
			ammo: ammoOf(w)
		});
	}
	const spare: Record<string, number> = {};
	const kinds = guns.map((g) => g.ammo);
	for (const { kind, n } of doc.gear.flatMap((g) => countsIn(g, kinds, rules)))
		spare[kind] = (spare[kind] ?? 0) + n;
	const wear: Gearbox['wear'] = [];
	const armed = new Set(weapons.map((w) => w.from));
	for (const entry of doc.gear) {
		const start = wearOf(entry);
		const key = gearKey(entry);
		if ((!armed.has(entry) && start === undefined) || wear.some((x) => x.key === key)) continue;
		wear.push({ key, name: withoutRounds(key), ...(start === undefined ? {} : { start }) });
	}
	return { guns, wear, spare };
}

export function playProfile(doc: CharacterDoc, ev: Evaluation, rules: Rules): PlayProfile {
	const s = characterSheet(doc, ev, rules);
	const edge = (id: string) => ev.state.edges.some((e) => e.id === id);
	const able = (id: string) => ev.state.abilities.some((a) => 'id' in a && a.id === id);
	const tough = able('construct') || able('undead') || able('elemental') || edge('harrowed');
	const ease = ev.state.augmentations.filter((a) => a.id === 'pain-editor').length;
	const box = gearbox(doc, s.weapons, rules);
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
				...s.armor.map((a) => ({ key: wornKey(a.name), name: a.name })).filter(unique)
			]
		}
	};
}
const unique = (x: { key: string }, i: number, all: { key: string }[]) =>
	all.findIndex((y) => y.key === x.key) === i;

/**
 * Unhurt, with a session's Bennies and every gun loaded as far as the rounds there are will go:
 * "M4 (40 rounds)" is 30 in the gun and 10 loose.
 */
export function freshState(p: PlayProfile): PlayState {
	const ammo: Record<string, number> = {};
	const guns: Record<string, GunState> = {};
	// What an NPC carries is not counted unless the GM counts it.
	for (const [kind, n] of p.kind === 'pc' ? Object.entries(p.gear.spare) : []) {
		ammo[kind] = n;
		for (const g of p.gear.guns.filter((x) => x.ammo === kind)) {
			const loaded = Math.min(g.capacity, ammo[kind]);
			ammo[kind] -= loaded;
			if (loaded < g.capacity) guns[g.key] = { loaded };
		}
	}
	return PlayState.parse({ bennies: p.bennies, powerPoints: p.powerPoints, ammo, guns });
}

// ---- reading a state ----------------------------------------------------------

export const loadedIn = (s: PlayState, g: Gun): GunState => s.guns[g.key] ?? { loaded: g.capacity };
export const wearNow = (s: PlayState, w: Gearbox['wear'][number]): number | undefined =>
	s.wear[w.key] ?? w.start;

/** The full or part-full magazines it has beside the one in the gun. */
export const magsFor = (s: PlayState, g: Gun): GunState[] => s.mags[g.key] ?? [];

/** The kinds of round a gun may take: its own, silver, and any other kind counted. */
export const kindsFor = (s: PlayState, g: Gun): string[] => [
	...new Set([
		g.ammo,
		loadedIn(s, g).ammo ?? g.ammo,
		...magsFor(s, g).map((m) => m.ammo ?? g.ammo),
		...Object.keys(s.ammo).filter((k) => k !== g.ammo && k.endsWith(g.ammo))
	])
];

/** The rounds of one kind, wherever they are. */
export interface Rounds {
	kind: string;
	/** Every one there is: in the guns, in other magazines and loose (Section 8). */
	total: number;
	/** In the guns. */
	loaded: number;
	/** In the magazines that are in no gun. */
	inMags: number;
	/** In neither; undefined when nobody has said how many. */
	loose?: number;
}
export function roundsOf(s: PlayState, p: PlayProfile): Rounds[] {
	const out = new Map<string, Rounds>();
	const at = (kind: string) => {
		const have = out.get(kind) ?? { kind, total: 0, loaded: 0, inMags: 0 };
		out.set(kind, have);
		return have;
	};
	for (const g of p.gear.guns) {
		const now = loadedIn(s, g);
		at(now.ammo ?? g.ammo).loaded += now.loaded;
		for (const m of magsFor(s, g)) at(m.ammo ?? g.ammo).inMags += m.loaded;
	}
	for (const [kind, n] of Object.entries(s.ammo)) at(kind).loose = n;
	for (const r of out.values()) r.total = r.loaded + r.inMags + (r.loose ?? 0);
	return [...out.values()];
}
/** How many of a kind there are, when they are counted. */
export const countOf = (s: PlayState, p: PlayProfile, kind: string): number | undefined =>
	roundsOf(s, p).find((r) => r.kind === kind && r.loose !== undefined)?.total;

/** A gear list as it stands: the rounds in it are those there are now. */
export const gearAsIs = (doc: CharacterDoc, s: PlayState, p: PlayProfile, rules: Rules): string[] =>
	gearNow(
		doc.gear,
		p.gear.guns.map((g) => g.ammo),
		(kind) => countOf(s, p, kind),
		rules
	);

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
		guns: [...new Set([...Object.keys(s.guns), ...Object.keys(s.mags)])].filter(
			(k) => !p.gear.guns.some((g) => g.key === k)
		),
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
	const { ammo, guns, mags, wear, faults, ...plain } = patch;
	const next: PlayState = {
		...fitState(s, p),
		...plain,
		ammo: mergeInto(s.ammo, ammo),
		guns: mergeInto(s.guns, guns),
		mags: mergeInto(s.mags, mags),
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
 * Put loose rounds of a kind into a magazine, as many as fit; without limit when they have not been
 * counted. Changing to another kind puts back what was in it.
 */
function fill(s: PlayState, g: Gun, have: GunState, kind: string, most = Infinity) {
	const old = have.ammo ?? g.ammo;
	const ammo: Record<string, number> = {};
	let loaded = have.loaded;
	if (old !== kind) {
		if (s.ammo[old] !== undefined) ammo[old] = s.ammo[old] + loaded;
		loaded = 0;
	}
	const loose = s.ammo[kind];
	const take = Math.min(Math.max(0, g.capacity - loaded), loose ?? Infinity, most);
	if (loose !== undefined) ammo[kind] = loose - take;
	const now: GunState = { loaded: loaded + take, ...(kind === g.ammo ? {} : { ammo: kind }) };
	return { now, ammo };
}
const withMags = (g: Gun, mags: GunState[]) => ({ [g.key]: mags.length ? mags : null });

/** Fill the gun from loose rounds: every gun that takes no magazine is loaded so. */
export function reload(
	s: PlayState,
	g: Gun,
	kind: string = loadedIn(s, g).ammo ?? g.ammo,
	most?: number
) {
	const { now, ammo } = fill(s, g, loadedIn(s, g), kind, most);
	const patch: StatePatch = { guns: { [g.key]: now }, ammo };
	return patch;
}
/** Put another magazine in the gun. The one that was in it is kept, with what is left in it. */
export function swapMag(s: PlayState, g: Gun, i: number): StatePatch {
	const mags = magsFor(s, g);
	const next = mags[i];
	if (!next) return {};
	return {
		guns: { [g.key]: next },
		mags: withMags(g, mags.with(i, loadedIn(s, g)))
	};
}
/** Fill a magazine that is not in the gun, from loose rounds. */
export function fillMag(s: PlayState, g: Gun, i: number, kind?: string, most?: number): StatePatch {
	const mags = magsFor(s, g);
	const have = mags[i];
	if (!have) return {};
	const { now, ammo } = fill(s, g, have, kind ?? have.ammo ?? g.ammo, most);
	return { mags: withMags(g, mags.with(i, now)), ammo };
}
/** One more magazine for a gun, empty. */
export const addMag = (s: PlayState, g: Gun): StatePatch => ({
	mags: withMags(g, [...magsFor(s, g), { loaded: 0 }])
});
/** Say how many rounds are in a magazine. */
export const setMag = (s: PlayState, g: Gun, i: number, loaded: number): StatePatch => ({
	mags: withMags(
		g,
		magsFor(s, g).map((m, j) => (j === i ? { ...m, loaded: Math.min(loaded, g.capacity) } : m))
	)
});
/** Take a magazine away. Its rounds are loose again, where those are counted. */
export function dropMag(s: PlayState, g: Gun, i: number): StatePatch {
	const mags = magsFor(s, g);
	const had = mags[i];
	if (!had) return {};
	const kind = had.ammo ?? g.ammo;
	const loose = s.ammo[kind];
	return {
		mags: withMags(g, mags.toSpliced(i, 1)),
		...(loose === undefined ? {} : { ammo: { [kind]: loose + had.loaded } })
	};
}
/**
 * What was kept for a gun that is no longer listed goes to one that is, or is forgotten. Rounds the
 * new gun has no room for are loose, where those are counted.
 */
export function moveGun(s: PlayState, from: string, to?: Gun): StatePatch {
	const gone: StatePatch = { guns: { [from]: null }, mags: { [from]: null } };
	if (!to) return gone;
	const ammo: Record<string, number> = {};
	const fit = (m: GunState): GunState => {
		const kind = m.ammo ?? to.ammo;
		const over = Math.max(0, m.loaded - to.capacity);
		const loose = ammo[kind] ?? s.ammo[kind];
		if (over && loose !== undefined) ammo[kind] = loose + over;
		return { ...m, loaded: m.loaded - over };
	};
	const [gun, mags] = [s.guns[from], s.mags[from]];
	return {
		guns: { ...gone.guns, ...(gun ? { [to.key]: fit(gun) } : {}) },
		mags: { ...gone.mags, ...(mags ? { [to.key]: [...magsFor(s, to), ...mags.map(fit)] } : {}) },
		ammo
	};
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

/**
 * Armor renamed since fights and Wear were first saved, by the name it had. Its key keeps that
 * name, or a saved character's Wear and ruined plates would be lost.
 */
const FORMERLY: Record<string, string> = {
	'Kevlar vest with steel plate': 'Steel inserts',
	'Kevlar vest with ceramic plate': 'Ceramic inserts',
	'Kevlar vest with trauma plate': 'Trauma plates'
};
/** What the state of a worn piece is kept under. */
export const wornKey = (name: string) => `worn:${FORMERLY[name] ?? name}`;
/** A gear key without its mark, and by the name the piece has now. */
export const wornName = (key: string) => {
	if (!key.startsWith('worn:')) return key;
	const name = key.slice('worn:'.length);
	return Object.keys(FORMERLY).find((now) => FORMERLY[now] === name) ?? name;
};

/** What a gear key is called: the weapon or the entry on the gear list. */
export const gearName = (key: string) => withoutRounds(wornName(key).split('|').at(-1)!);
/** Which of a vest's plates this is. */
export const plateName = (key: string) =>
	`${gearName(key.replace(/\|back$/, ''))}, ${key.endsWith('|back') ? 'back' : 'front'} plate`;

/** "5.56mm: 97 (30 loaded, 57 in magazines, 10 loose)". */
export function roundsText(r: Rounds): string {
	const parts = [
		...(r.loaded ? [`${r.loaded} loaded`] : []),
		...(r.inMags ? [`${r.inMags} in magazines`] : []),
		...(r.loose === undefined ? [] : [`${r.loose} loose`])
	];
	return `${r.kind}: ${r.total} (${parts.join(', ')})`;
}
/** "2 more magazines: 30, 12 silver 5.56mm". */
export const magsText = (mags: GunState[]) =>
	`${mags.length} more ${mags.length === 1 ? 'magazine' : 'magazines'}: ${mags
		.map((m) => `${m.loaded}${m.ammo ? ` ${m.ammo}` : ''}`)
		.join(', ')}`;
/** Worth telling: they are counted, or they are in a magazine somebody added. */
export const roundsKept = (s: PlayState, p: PlayProfile) =>
	roundsOf(s, p).filter((r) => r.loose !== undefined || r.inMags);

/** How long an injury lasts, as the Vigor roll decides (SWADE p. 95). */
export const UNTIL = {
	healed: ' (until healed)',
	day: ' (a day)',
	ever: ' (permanent)'
};
/** Down to this many Wounds. All but a permanent injury go with the last of them (SWADE p. 95). */
export function healedTo(s: PlayState, wounds: number): StatePatch {
	const kept = s.injuries.filter(
		(i) => !i.name.endsWith(UNTIL.healed) && !i.name.endsWith(UNTIL.day)
	);
	return {
		wounds,
		...(wounds === 0 && kept.length < s.injuries.length ? { injuries: kept } : {})
	};
}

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
		const mags = magsFor(s, g);
		const counted = s.ammo[now.ammo ?? g.ammo] !== undefined;
		if (now.loaded !== g.capacity || now.ammo || mags.length || counted)
			out.push(
				`${g.name}: ${now.loaded} of ${g.capacity} loaded${now.ammo ? `, ${now.ammo}` : ''}${mags.length ? `, ${magsText(mags)}` : ''}`
			);
	}
	for (const [k, v] of Object.entries(s.faults)) out.push(`${gearName(k)}: ${FAULT_NAMES[v]}`);
	for (const k of s.plates) out.push(`${plateName(k)} ruined`);
	for (const r of roundsKept(s, p)) out.push(roundsText(r));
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
	for (const g of p.gear.guns) {
		const [x, y] = [magsFor(a, g), magsFor(b, g)];
		if (JSON.stringify(x) !== JSON.stringify(y))
			out.push(`${g.name} has ${y.length ? magsText(y) : 'no more magazines'}`);
	}
	for (const k of new Set([...Object.keys(a.ammo), ...Object.keys(b.ammo)]))
		if (b.ammo[k] === undefined) out.push(`${k} not counted`);
		else {
			// From magazine to magazine they are as many as they were.
			const [was, is] = [countOf(a, p, k), countOf(b, p, k)];
			if (was !== is) out.push(`${is} left of ${k}`);
		}
	for (const k of new Set([...Object.keys(a.wear), ...Object.keys(b.wear)])) {
		if (a.wear[k] === b.wear[k]) continue;
		const w = p.gear.wear.find((x) => x.key === k);
		if (!w && b.wear[k] === undefined) {
			out.push(`${gearName(k)} no longer tracked`);
			continue;
		}
		out.push(`${w?.name ?? gearName(k)} at Wear ${b.wear[k] ?? w?.start ?? 'as listed'}`);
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
