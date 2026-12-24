/**
 * What a player sees of a fight. Everything here is an allow-list: each thing sent is named, so
 * nothing the GM keeps back is ever sent and then hidden, and a field added to a combatant later
 * stays with the GM until it is added here too.
 */
import { actsOf, EDGE_USES, triesOf, usesLeft, type Try } from './actions.ts';
import { isJoker, type Card } from './cards.ts';
import { apply, type StepBody } from './fight.ts';
import { outcomeOf } from './damage.ts';
import { rollText } from './draft.ts';
import { ATTRIBUTES, has, SKILLS, type Arm, type Caster } from './fighter.ts';
import { held, owedText } from './hands.ts';
import { CheckAsk, type CheckMatter, type Purpose, type Shot } from './matter.ts';
import { active, checkMods, TRAIT_FOR, traitDie, traitName } from './mods.ts';
import { plusses } from './roll.ts';
import { follow, seenDeeds, type Deed, type SeenDeed } from './deeds.ts';
import { nameOf, seen, type SeenCombatant } from './seen.ts';
import { inView, seenMap, type SeenMap, type Spot } from './map.ts';
import { gearName, isOut, type PlayProfile, type PlayState } from './state.ts';
import type { Trait } from '../dice.ts';
import {
	combatantOf,
	countdown,
	emptyFight,
	fighterKey,
	fighterOf,
	membersOf,
	upIn,
	type Combatant,
	type Fight,
	type Loading,
	type Posture,
	type Unit
} from './table.ts';

/**
 * A fight, with the turns that have come up this round, who in each was up to acting then, and
 * whether a player has ended it; and what has been done in this round and the last.
 */
export interface Watched {
	fight: Fight;
	turns: { unit: string; up: string[]; ended?: true }[];
	deeds: Deed[];
}

const unwatched = (): Watched => ({ fight: emptyFight(), turns: [], deeds: [] });

/** One step more. */
export function watch(w: Watched, step: StepBody): Watched {
	const fight = apply(w.fight, step);
	let turns = step.type === 'deal' ? [] : w.turns;
	if ((step.type === 'next' || step.type === 'hold') && step.by) {
		const at = turns.findLastIndex((t) => t.unit === step.unit);
		turns = turns.map((t, i) => (i === at ? { ...t, ended: true } : t));
	}
	const now = fight.turns.at(-1);
	if (now && (now !== turns.at(-1)?.unit || turns.at(-1)?.ended))
		turns = [...turns, { unit: now, up: upIn(fight, now).map((c) => c.id) }];
	return { fight, turns, deeds: follow(w.deeds, w.fight, step, fight) };
}

export const replayWatched = (steps: readonly StepBody[]): Watched =>
	steps.reduce(watch, unwatched());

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

/** A player character in full: the viewer's own, or another of the party. */
export interface SeenMine {
	id: string;
	characterId: string;
	name: string;
	profile: PlayProfile;
	state: PlayState;
	posture: Posture[];
	/** A Tactician's cards still to give. */
	spare: Card[];
	/**
	 * It is their turn; or it is, on a card that others act on too, which the GM ends; or it still
	 * stands at theirs, though they have ended it.
	 */
	turn?: 'now' | 'shared' | 'ended';
	/** Actions meant and used, in their own turn; `fixed` once a roll was made with so many. */
	acts?: { of: number; spent: number; fixed: boolean; move?: 'moved' | 'ran' };
	/** What they can attack with. */
	arms: Arm[];
	/** Attacks their Edges give, and how many times more this round. */
	edges: Record<string, number>;
	/** What they can roll, untrained skills too. */
	traits: SeenTrait[];
	/** Their powers, and what they are used with. */
	caster?: Caster;
	/** What they can try to be rid of or put right, in their turn. */
	tries: SeenTry[];
	/** On Hold, and may act when they like. */
	hold: boolean;
	/** Their own attack on the table, for as long as there is something for them to do about it. */
	attack?: SeenAttack;
	/** Reloading begun, by gun. */
	loading: Loading;
	/** Hits with Wounds in them, which wait to be Soaked or taken. */
	hits: SeenHit[];
	/** Rolls that something done to them, or a Critical Failure, calls for. */
	owed: SeenOwed[];
	/** A roll of theirs on the table, not settled yet. */
	roll?: SeenRoll;
	/** What a Benny can be spent on now. */
	uses: BennyUse[];
}
export interface SeenTrait {
	id: string;
	name: string;
	die: Trait;
	untrained: boolean;
}
export interface SeenTry extends Try {
	/** The Trait it takes. */
	trait: string;
	/** The thing it is done to. */
	name?: string;
}
/** A hit on the viewer's own whose damage is rolled. Which shot it was of how many is not told. */
export interface SeenHit {
	damage: number;
	wounds: number;
	soaked: number;
	/** Another Benny could still help. */
	open: boolean;
}
/**
 * The viewer's own attack. Neither what had to be reached nor how the damage compares is told, for
 * a foe's Parry and Toughness are the GM's; nor is anyone hidden who was caught in it.
 */
export interface SeenAttack {
	arm: string;
	dice: string;
	crit: boolean;
	tries: number;
	/** A Benny would buy the roll again. */
	again: boolean;
	/** Who is under the template is for the GM to say. */
	wait: boolean;
	/** There are hits whose damage they can roll. */
	roll: boolean;
	shots: SeenShot[];
}
export interface SeenShot {
	to: string;
	how: 'miss' | 'cover' | 'hit' | 'raise' | 'clear';
	/** What the modifiers come to: the names of some would tell of the target. */
	plus: number;
	total: number;
	damage?: number;
	/** A Benny would buy the damage again. */
	again: boolean;
	/** The GM has settled it. */
	done: boolean;
}
export interface SeenOwed {
	/** What it is for, and the Trait it takes. */
	text: string;
	trait: string;
	plus: number;
	tn: number;
	/** What may have been in the hand that was hit, where they have to say. */
	things?: { key: string; name: string }[];
}
/** Whose names are behind its modifiers is not told: only what they come to. */
export interface SeenRoll {
	text: string;
	trait: string;
	dice: string;
	plus: number;
	total: number;
	tn: number;
	/** Somebody rolled against it, and what they rolled is the GM's. */
	opposed: boolean;
	/** Raises, or below 0 for a failure. */
	raises: number;
	crit: boolean;
	/** How many times it has been rolled; the best is what is shown. */
	tries: number;
	/** A Benny would buy it again. */
	again: boolean;
	/** They may let it stand; if not, the GM does. */
	settle: boolean;
}
/** Somebody on the map, by the same id as in the turn order. */
export interface SeenToken extends Spot {
	id: string;
}
export interface PlayerView {
	round: number;
	/** Everyone there can see how light it is. */
	light: number;
	/** The map, once the GM shows it, and those they can see on it. */
	map?: SeenMap & { tokens: SeenToken[] };
	/** Everyone the viewer can see has acted. */
	over: boolean;
	turns: SeenTurn[];
	/** What was done in this round and the last, the newest first. */
	deeds: SeenDeed[];
	mine: SeenMine[];
	/** The rest of the party, in full too, though only their own players act with them. */
	party: SeenMine[];
}

/** The shots at this one that wait with Wounds in them, by their place in the attack. */
export function hitsOn(f: Fight, c: Combatant): { shot: number; hit: SeenHit }[] {
	const m = f.matter;
	if (m?.kind !== 'attack') return [];
	return m.shots.flatMap((s, shot) => {
		if (s.to !== c.id || s.done || s.evaded || s.item || !s.damage) return [];
		const { wounds } = outcomeOf(s.damage, c.state, fighterOf(f, c));
		if (!wounds) return [];
		const soaked = Math.min(wounds, s.soak?.removed ?? 0);
		const open = soaked < wounds && !s.soak?.crit && c.state.bennies > 0;
		return [{ shot, hit: { damage: s.damage.total, wounds, soaked, open } }];
	});
}

/**
 * Rolls that come of what has been done to somebody, or of their own Critical Failure, and what
 * each is for. A plain Trait roll may be the GM's secret, and is not among them.
 */
const REACTIONS: Partial<Record<Purpose, string>> = {
	unshake: 'to shake it off',
	unstun: 'to recover from being Stunned',
	stun: 'to resist being Stunned',
	bleeding: 'to live, Bleeding Out',
	incapacitated: 'for being brought down',
	fear: 'against Fear',
	footing: 'to stay standing',
	grip: 'to keep hold of a weapon',
	fumble: 'to keep hold of a weapon',
	stumble: 'to stay standing',
	free: 'to break free',
	unjam: 'to clear the jam',
	load: 'to reload on the run',
	regenerate: 'to regenerate',
	patch: 'for a Hasty Repair',
	support: 'to lend Support',
	test: 'to Test',
	grapple: 'to grapple with',
	push: 'to Push',
	heal: 'to treat'
};
/** Those done to somebody, who is named if players can see them. */
const TO_ANOTHER: Purpose[] = ['test', 'grapple', 'push', 'heal'];

function rollFor(f: Fight, c: Combatant, m: CheckMatter): string | undefined {
	if (m.as === 'cast') {
		const powers = f.fighters[fighterKey(c)]?.caster?.powers;
		return `to use ${powers?.find((p) => p.id === m.cast?.power)?.name ?? 'a power'}`;
	}
	const text = REACTIONS[m.as];
	if (!text || !TO_ANOTHER.includes(m.as)) return text;
	const to = f.combatants.find((t) => t.id === m.to);
	return `${text} ${to?.shown ? nameOf(to) : 'someone'}`;
}

/** This one's own such roll on the table, and where it stands there. */
export function rollOf(f: Fight, c: Combatant): { at: number; roll: SeenRoll } | undefined {
	const m = f.matter;
	const text = m?.kind === 'check' && m.done === undefined && rollFor(f, c, m);
	if (!text) return undefined;
	const at = m.rolls.findIndex((r) => r.who.length === 1 && r.who[0] === c.id);
	const r = m.rolls[at];
	if (!r) return undefined;
	const opposed = Boolean(m.against?.length);
	return {
		at,
		roll: {
			text,
			trait: r.name,
			dice: rollText(r.roll),
			plus: plusses(r.mods),
			total: r.total,
			tn: r.tn,
			opposed,
			raises: r.raises,
			crit: r.roll.crit,
			tries: r.tries,
			again: !r.roll.crit && c.state.bennies > 0,
			// What Fear does is on a table that the GM may roll by hand.
			// Whoever it goes against may have a Benny spent on them yet, and Backlash is the GM's too.
			settle:
				m.rolls.length === 1 &&
				m.as !== 'fear' &&
				!(opposed && r.raises >= 0) &&
				!(m.as === 'cast' && r.roll.crit)
		}
	};
}

/** The count lasts till the next deal, so it tells nothing of when the GM ended the turn. */
function actsIn(turn: SeenMine['turn'], c: Combatant): Pick<SeenMine, 'acts'> {
	if (turn !== 'now' && turn !== 'shared') return {};
	const { of, spent, rolled, move } = actsOf(c);
	return { acts: { of, spent, fixed: Boolean(rolled), ...(move ? { move } : {}) } };
}

/** A fight from before sheets were kept in it has nothing to say of this. */
function fightsWith(
	f: Fight,
	c: Combatant,
	turn: SeenMine['turn']
): Pick<SeenMine, 'arms' | 'edges' | 'traits' | 'tries' | 'caster'> {
	const x = f.fighters[fighterKey(c)];
	if (!x) return { arms: [], edges: {}, traits: [], tries: [] };
	const edges: Record<string, number> = has(x, 'double-tap') ? { 'double-tap': 1 } : {};
	for (const [what] of EDGE_USES) {
		const left = usesLeft(x, c, what);
		if (left) edges[what] = left;
	}
	const ids = [
		...Object.keys(ATTRIBUTES),
		...new Set([...Object.keys(SKILLS), ...Object.keys(x.skills)])
	];
	const tries = turn === 'now' || turn === 'shared' ? triesOf(x, c) : [];
	return {
		arms: x.arms,
		edges,
		traits: ids.map((id) => ({ id, name: traitName(x, id), ...traitDie(x, c.state, id) })),
		tries: tries.map((t) => ({
			...t,
			trait: traitName(x, TRAIT_FOR[t.as]!),
			...(t.gear ? { name: gearName(t.gear) } : {})
		})),
		...(x.caster ? { caster: x.caster } : {})
	};
}

/** This one's own attack, and the places in it of the shots that are told. */
export function attackOf(
	f: Fight,
	c: Combatant,
	turn: SeenMine['turn'],
	sees: (id: string) => boolean
): { at: number[]; seen: SeenAttack } | undefined {
	const m = f.matter;
	if (m?.kind !== 'attack' || m.rolls.length !== 1 || m.rolls[0]!.by !== c.id) return undefined;
	const { roll, tries } = m.rolls[0]!;
	const at = m.shots.flatMap((s, i) => (sees(s.to) ? [i] : []));
	const aim = m.area && sees(m.area.aim.to) ? m.area.aim : undefined;
	if (!at.length && !aim) return undefined;
	const early = !m.area?.caught && !m.shots.some((s) => s.damage || s.done);
	const paid = c.state.bennies > 0;
	const tell = (s: Shot): SeenShot => ({
		to: nameOf(combatantOf(f, s.to)),
		how: s.evaded
			? 'clear'
			: s.raises < 0
				? s.cover
					? 'cover'
					: 'miss'
				: s.raises
					? 'raise'
					: 'hit',
		plus: plusses(s.mods),
		total: s.total,
		...(s.damage ? { damage: s.damage.total } : {}),
		again: Boolean(s.damage && !s.done && paid),
		done: Boolean(s.done)
	});
	const shots = at.map((i) => m.shots[i]!);
	const waiting = shots.some((s) => !s.done && !s.evaded && s.raises >= 0);
	const wait = Boolean(aim && aim.raises >= 0 && !m.area!.caught);
	const again = early && paid && !roll.crit;
	const inTurn = turn === 'now' || turn === 'shared' || m.options.free !== 'no';
	// Once it is over, and the turn with it, the account tells of it.
	if (!waiting && !wait && !(inTurn && early)) return undefined;
	return {
		at,
		seen: {
			arm: m.arm.name,
			dice: rollText(roll),
			crit: roll.crit,
			tries,
			again,
			wait,
			roll: shots.some((s) => !s.done && !s.evaded && s.raises >= 0 && !s.damage),
			shots: (at.length ? shots : [aim!]).map(tell)
		}
	};
}

function owedBy(f: Fight, c: Combatant): SeenOwed[] {
	if (c.state.dead || !c.owes.length) return [];
	const x = fighterOf(f, c);
	return c.owes.map((o, owed) => {
		const trait = TRAIT_FOR[o.roll]!;
		const ask = CheckAsk.parse({ type: 'check', who: [c.id], as: o.roll, owed });
		return {
			text: owedText(o),
			trait: traitName(x, trait),
			plus: plusses(active(checkMods(f, c, ask, trait), [], [])),
			tn: o.tn ?? 4,
			...(o.roll === 'grip' && !o.gear
				? { things: held(x, c).map((a) => ({ key: a.gear!, name: a.name })) }
				: {})
		};
	});
}

/**
 * A new card is bought before anyone acts, which is judged by what the player can see: a refusal
 * would tell of somebody hidden who has.
 */
function bennyUses(c: Combatant, turns: readonly SeenTurn[], ended: boolean): BennyUse[] {
	const s = c.state;
	if (!s.bennies || s.dead) return [];
	const card = turns.find((t) => t.id === c.unit)?.card;
	const early = !ended && Boolean(card && !isJoker(card)) && turns.every((t) => !t.done);
	return [
		...(s.shaken ? (['shaken'] as const) : []),
		...(early && !s.incapacitated ? (['card'] as const) : []),
		...(s.powerPoints < c.profile.powerPoints ? (['power'] as const) : []),
		'story'
	];
}

/**
 * The fight for someone whose characters these are, as it would look without whoever is hidden from
 * them. While one of those acts, the turn stays where they last saw it, or is already on the first
 * they can see: an empty place in the turn order would give it away. A turn in which nobody they can
 * see is up has no card, though someone hidden may still act on it.
 */
export function playerView(
	{ fight: f, turns, deeds }: Watched,
	own: ReadonlySet<string>
): PlayerView {
	const isMine = (c: Combatant) => c.profile.kind === 'pc' && own.has(c.characterId);
	const visible = (c: Combatant) => c.shown || isMine(c);
	const isFellow = (c: Combatant) =>
		!isMine(c) && c.shown && c.profile.kind === 'pc' && c.side === 'heroes';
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
	/** Whether the GM or someone hidden has moved on since is not told: it would give them away. */
	const turnOf = (c: Combatant): SeenMine['turn'] => {
		if (c.unit !== now) return undefined;
		if (turns.findLast((t) => t.unit === now)?.ended) return 'ended';
		const others = upIn(f, now).some((x) => !isMine(x) && visible(x));
		return others ? 'shared' : 'now';
	};
	const sees = (id: string) => f.combatants.some((c) => c.id === id && visible(c));
	const attackIn = (c: Combatant): Pick<SeenMine, 'attack'> => {
		const found = attackOf(f, c, turnOf(c), sees);
		return found ? { attack: found.seen } : {};
	};
	const inFull = (c: Combatant): SeenMine => ({
		id: c.id,
		characterId: c.characterId,
		name: nameOf(c),
		profile: c.profile,
		state: c.state,
		posture: c.posture,
		spare: f.spare.filter((s) => s.from === c.id).map((s) => s.card),
		...actsIn(turnOf(c), c),
		loading: c.loading ?? {},
		...fightsWith(f, c, turnOf(c)),
		hold: Boolean(f.units.find((u) => u.id === c.unit)?.hold),
		...attackIn(c),
		hits: hitsOn(f, c).map((x) => x.hit),
		owed: owedBy(f, c),
		...(rollOf(f, c) ? { roll: rollOf(f, c)!.roll } : {}),
		...(turnOf(c) ? { turn: turnOf(c) } : {}),
		uses: bennyUses(c, seenTurns, turnOf(c) === 'ended')
	});
	return {
		round: f.round,
		light: f.light,
		...(f.map && f.mapShown
			? {
					map: {
						...seenMap(f.map),
						tokens: f.combatants.flatMap((c) =>
							// Whoever stands on hidden ground is out of sight, but for the players' own.
							c.at && visible(c) && (c.profile.kind === 'pc' || inView(f.map!, c.at))
								? [{ id: c.id, ...c.at }]
								: []
						)
					}
				}
			: {}),
		over: f.round > 0 && now === undefined && !next,
		turns: seenTurns,
		deeds: seenDeeds(f, deeds, isMine, isFellow),
		mine: f.combatants.filter(isMine).map(inFull),
		party: f.combatants.filter(isFellow).map(inFull)
	};
}
