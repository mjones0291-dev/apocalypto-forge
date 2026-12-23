/**
 * What a player sees of a fight. Everything here is an allow-list: each thing sent is named, so
 * nothing the GM keeps back is ever sent and then hidden, and a field added to a combatant later
 * stays with the GM until it is added here too.
 */
import { isJoker, type Card } from './cards.ts';
import { apply, type StepBody } from './fight.ts';
import { FLAG_NAMES, isOut, type Flag, type PlayProfile, type PlayState } from './state.ts';
import {
	countdown,
	emptyFight,
	membersOf,
	upIn,
	type Combatant,
	type Fight,
	type Posture,
	type Side,
	type Unit
} from './table.ts';

/** A fight, with the turns that have come up this round, and who in each was up to acting then. */
export interface Watched {
	fight: Fight;
	turns: { unit: string; up: string[] }[];
}

export function replayWatched(steps: readonly StepBody[]): Watched {
	let fight = emptyFight();
	let turns: Watched['turns'] = [];
	for (const step of steps) {
		fight = apply(fight, step);
		if (step.type === 'deal') turns = [];
		const now = fight.turns.at(-1);
		if (now && now !== turns.at(-1)?.unit)
			turns = [...turns, { unit: now, up: upIn(fight, now).map((c) => c.id) }];
	}
	return { fight, turns };
}

export interface SeenCombatant {
	id: string;
	name: string;
	side: Side;
	/** The viewer's own. */
	mine: boolean;
	/** A foe that is down, whether dead or not; a player character's own words are in `signs`. */
	down: boolean;
	/** Conditions anyone can see, in the rules' own words. */
	signs: string[];
	wounds?: number;
	fatigue?: number;
	parry?: string;
	toughness?: string;
}
export interface SeenTurn {
	id: string;
	card: Card | null;
	hold: boolean;
	done: boolean;
	now: boolean;
	interrupted: boolean;
	who: SeenCombatant[];
}
/** Getting over being Shaken, 5 Power Points, a new card, or the story (SWADE p. 90). */
export type BennyUse = 'shaken' | 'power' | 'card' | 'story';

/** The viewer's own character, in full: they have it on its own page too. */
export interface SeenMine {
	id: string;
	characterId: string;
	name: string;
	profile: PlayProfile;
	state: PlayState;
	posture: Posture[];
	/** A Tactician's cards still to give. */
	spare: Card[];
	/** What a Benny can be spent on now. */
	uses: BennyUse[];
}
export interface PlayerView {
	round: number;
	/** Everyone there can see how light it is. */
	light: number;
	/** Everyone the viewer can see has acted. */
	over: boolean;
	turns: SeenTurn[];
	mine: SeenMine[];
}

/** What shows on a foe. Whether one that is down is dead is not among them. */
const PLAIN: Flag[] = [
	'shaken',
	'stunned',
	'distracted',
	'vulnerable',
	'prone',
	'entangled',
	'bound'
];
const OF_HEROES: Flag[] = ['dead', 'incapacitated', 'bleedingOut', ...PLAIN];

/**
 * A new card is bought before anyone acts, which is judged by what the player can see: a refusal
 * would tell of somebody hidden who has.
 */
function bennyUses(c: Combatant, turns: readonly SeenTurn[]): BennyUse[] {
	const s = c.state;
	if (!s.bennies || s.dead) return [];
	const card = turns.find((t) => t.id === c.unit)?.card;
	const early = Boolean(card && !isJoker(card)) && turns.every((t) => !t.done);
	return [
		...(s.shaken ? (['shaken'] as const) : []),
		...(early && !s.incapacitated ? (['card'] as const) : []),
		...(s.powerPoints < c.profile.powerPoints ? (['power'] as const) : []),
		'story'
	];
}

/** A name the GM gave it for the fight is the GM's, so a player character goes by its own. */
const nameOf = (c: Combatant) => c.alias ?? (c.profile.kind === 'pc' ? c.profile.name : 'Someone');

function seen(c: Combatant, mine: boolean): SeenCombatant {
	const pc = c.profile.kind === 'pc';
	const s = c.state;
	const shows = (what: Combatant['reveal'][number]) => c.reveal.includes(what);
	return {
		id: c.id,
		name: nameOf(c),
		side: c.side,
		mine,
		down: s.dead || s.incapacitated,
		signs: [
			...(pc ? OF_HEROES : PLAIN).filter((f) => s[f]).map((f) => FLAG_NAMES[f]),
			...(pc ? c.posture.map((p) => (p === 'aim' ? 'Aiming' : 'Defending')) : [])
		],
		...(pc || shows('wounds') ? { wounds: s.wounds, fatigue: s.fatigue } : {}),
		...(shows('parry') ? { parry: c.profile.parry } : {}),
		...(shows('toughness') ? { toughness: c.profile.toughness } : {})
	};
}

/**
 * The fight for someone whose characters these are, as it would look without whoever is hidden from
 * them. While one of those acts, the turn stays where they last saw it, or is already on the first
 * they can see: an empty place in the turn order would give it away. A turn in which nobody they can
 * see is up has no card, though someone hidden may still act on it.
 */
export function playerView({ fight: f, turns }: Watched, own: ReadonlySet<string>): PlayerView {
	const isMine = (c: Combatant) => c.profile.kind === 'pc' && own.has(c.characterId);
	const visible = (c: Combatant) => c.shown || isMine(c);
	const inSight = (u: Unit) => membersOf(f, u.id).filter(visible);
	const active = (u: Unit) => inSight(u).some((c) => !isOut(c.state, c.profile));

	const order = countdown(f).filter((u) => inSight(u).length);
	const next = order.find((u) => u.card && !u.done && !u.hold && active(u));
	/** They saw it begin: someone they can see was up to acting then. */
	const seenToBegin = (t: Watched['turns'][number]) =>
		f.combatants.some((c) => c.unit === t.unit && visible(c) && t.up.includes(c.id));
	const last = turns.at(-1);
	let now: string | undefined;
	if (f.turns.length && last)
		if (seenToBegin(last)) now = last.unit;
		else if (next) now = turns.findLast(seenToBegin)?.unit ?? next.id;

	const live = (u: Unit) => u.id === now || active(u);
	const idle = f.units.filter((u) => inSight(u).length && !live(u));
	const seenTurns = [...order.filter(live), ...idle].map((u): SeenTurn => ({
		id: u.id,
		card: live(u) ? u.card : null,
		hold: live(u) && u.hold && u.id !== now,
		done: live(u) && u.done && u.id !== now,
		now: u.id === now,
		interrupted: live(u) && f.turns.includes(u.id) && u.id !== now,
		who: inSight(u).map((c) => seen(c, isMine(c)))
	}));
	return {
		round: f.round,
		light: f.light,
		over: f.round > 0 && now === undefined && !next,
		turns: seenTurns,
		mine: f.combatants.filter(isMine).map((c) => ({
			id: c.id,
			characterId: c.characterId,
			name: nameOf(c),
			profile: c.profile,
			state: c.state,
			posture: c.posture,
			spare: f.spare.filter((s) => s.from === c.id).map((s) => s.card),
			uses: bennyUses(c, seenTurns)
		}))
	};
}
