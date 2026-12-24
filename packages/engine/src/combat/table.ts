/**
 * What a fight is made of, and how to read it. The steps that change it are in `fight.ts`; the
 * rules of attacks and rolls, which ask these questions too, are beside it.
 */
import { cardValue, type Card } from './cards.ts';
import type { Fighter } from './fighter.ts';
import type { FightMap, Spot } from './map.ts';
import type { Matter, Purpose } from './matter.ts';
import type { Plus } from './roll.ts';
import { isOut, type PlayProfile, type PlayState } from './state.ts';

export type Side = 'heroes' | 'foes' | 'others';
export const SIDE_NAMES: Record<Side, string> = {
	heroes: 'Heroes',
	foes: 'Foes',
	others: 'Others'
};

export interface Combatant {
	id: string;
	characterId: string;
	/** The version of the sheet it fights with. */
	version: number;
	name: string;
	side: Side;
	/** Its state goes back to its character: every player character's, and any other as chosen. */
	keep: boolean;
	/** The turn it acts on. */
	unit: string;
	profile: PlayProfile;
	state: PlayState;
	/** Distracted or Vulnerable since its own turn began, so it lasts through the next one. */
	fresh: string[];
	/** Actions this round: none kept is one meant and none used. */
	acts?: Acts;
	/** Reloading begun, by gun. */
	loading?: Loading;
	/** What it can do only so often, and how many times it has this round. */
	used: Record<string, number>;
	/** Defending or Aiming since its last turn. */
	posture: Posture[];
	/** Support waiting for its next roll (SWADE p. 106). */
	boosts: Boost[];
	/** Rolls it must still make, when it is brought down. */
	owes: Owed[];
	/** Wear each thing took in this fight, which a Hasty Repair can undo (Section 7). */
	gained: Record<string, number>;
	/** Players see it. A player character is seen from the start, and anyone else once shown. */
	shown: boolean;
	/** What players know it as: `name` is the GM's own. */
	alias?: string;
	/** What else the GM lets players see of it. */
	reveal: Reveal[];
	/** The GM's word on whether thermal sights find it; if not given, its sheet decides. */
	cold?: boolean;
	/** Where it is on the map, once it has been put there. */
	at?: Spot;
}

export interface Acts {
	/** How many it means to take in its turn. */
	of: number;
	spent: number;
	/** A roll has been made with that many, so a player cannot change it. */
	rolled?: true;
	/** How it has gone this turn, as its player says: running hinders all it does. */
	move?: 'moved' | 'ran';
	/** Rolls to recover made this turn: there is one of each, at the start of it. */
	tried?: Purpose[];
}
/** What is being loaded into each gun, and the actions already spent on it. */
export type Loading = Record<string, { what: string; n: number }>;

export const REVEALS = ['wounds', 'parry', 'toughness'] as const;
export type Reveal = (typeof REVEALS)[number];

export type Posture = 'defend' | 'aim';
/** Help on its next roll of one Trait, or of any when none is named. */
export interface Boost extends Plus {
	trait?: string;
}
export interface Owed {
	/**
	 * Brought down (SWADE p. 95), Pushed (p. 104), or made to drop what it holds (p. 100); or its own
	 * Critical Failure, which may cost it the weapon or its footing (Section 7).
	 */
	roll: 'incapacitated' | 'footing' | 'grip' | 'fumble' | 'stumble';
	/** The injury the blow has already given it. */
	injury?: string;
	/** A penalty to it, and what it has to reach when that is not 4. */
	value?: number;
	tn?: number;
	/** The weapon that was struck. When it was the hand, the GM says what was in it. */
	gear?: string;
}

/** Whoever acts on one Action Card: a Wild Card, or a group of Extras. */
export interface Unit {
	id: string;
	name: string;
	card: Card | null;
	hold: boolean;
	done: boolean;
}

export interface Fight {
	round: number;
	combatants: Combatant[];
	units: Unit[];
	/** Cards out of the deck since it was last shuffled. */
	used: Card[];
	/** A Joker was dealt this round, so the deck is shuffled before the next. */
	shuffle: boolean;
	/** Whose turn it is, last; the ones before were interrupted and take theirs up again. */
	turns: string[];
	/** The GM's Bennies. */
	pool: number;
	/** A Tactician's cards, to give away or discard. */
	spare: { from: string; card: Card }[];
	/** What each sheet fights with, by `fighterKey`: sixty Extras share one. */
	fighters: Record<string, Fighter>;
	/** The attack or the roll being worked through. */
	matter: Matter | null;
	/** Players may follow it. */
	shared: boolean;
	/** The Illumination penalty everywhere in it: 0, −2, −4 or −6. */
	light: number;
	/** The map it is fought on, if there is one. A fight never needs it. */
	map?: FightMap;
	/** Players see the map. */
	mapShown?: boolean;
	ended: boolean;
}

export const emptyFight = (): Fight => ({
	round: 0,
	combatants: [],
	units: [],
	used: [],
	shuffle: false,
	turns: [],
	pool: 0,
	spare: [],
	fighters: {},
	matter: null,
	shared: false,
	light: 0,
	ended: false
});

export const fighterKey = (c: { characterId: string; version: number }) =>
	`${c.characterId}@${c.version}`;

// ---- reading a fight ----------------------------------------------------------

export class FightError extends Error {}

export const unitOf = (f: Fight, id: string): Unit => {
	const u = f.units.find((x) => x.id === id);
	if (!u) throw new FightError('That turn is no longer in the fight.');
	return u;
};
export function combatantOf(f: Fight, id: string): Combatant {
	const c = f.combatants.find((x) => x.id === id);
	if (!c) throw new FightError('That combatant is no longer in the fight.');
	return c;
}
export const membersOf = (f: Fight, unit: string) => f.combatants.filter((c) => c.unit === unit);
export const upIn = (f: Fight, unit: string) =>
	membersOf(f, unit).filter((c) => !isOut(c.state, c.profile));
/** Somebody in it still takes a turn. */
export const isActive = (f: Fight, unit: string) => upIn(f, unit).length > 0;

export const currentUnit = (f: Fight): Unit | undefined =>
	f.units.find((u) => u.id === f.turns.at(-1));

/** The countdown: cards from the highest, then whoever is on Hold, then whoever has no card. */
export function countdown(f: Fight): Unit[] {
	const at = (u: Unit) => (u.card ? cardValue(u.card) : u.hold ? 0 : -1);
	return f.units
		.map((u, i) => ({ u, i }))
		.sort((a, b) => at(b.u) - at(a.u) || a.i - b.i)
		.map((x) => x.u);
}

/** Whose card comes up next, when no one is on Hold or interrupting. */
export const upNext = (f: Fight): Unit | undefined =>
	countdown(f).find((u) => u.card && !u.done && !u.hold && isActive(f, u.id));

/** Everyone who was going to act has. Someone may still be on Hold. */
export const roundOver = (f: Fight) => !f.turns.length && !upNext(f);

/** What a combatant fights with. A fight saved before the app rolled attacks has none. */
export function fighterOf(f: Fight, c: Combatant): Fighter {
	const x = f.fighters[fighterKey(c)];
	if (!x) throw new FightError(`Take ${c.name}'s sheet again first: this fight is from before.`);
	return x;
}

export const list = (names: string[]) =>
	names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
export const sentence = (...parts: string[]) => parts.filter(Boolean).join(' ');
