/**
 * A fight as a list of steps. `replay` works out how it stands by applying them in order, so
 * taking the last step off undoes it exactly, and nothing about a fight lives anywhere else.
 *
 * `plan` turns what the GM asks for into a step. Whatever chance decides (the cards) is settled
 * there and written into the step; `apply` only reads it, so a replay never draws again.
 */
import { isCold, LIGHTS, lightName } from './light.ts';
import { fits, paintMap, roomFor, type FightMap, type Paint, type Run, type Spot } from './map.ts';
import {
	cardText,
	cardValue,
	Draw,
	drawCard,
	isJoker,
	type Card,
	type CardTraits
} from './cards.ts';
import { planRoll } from './act.ts';
import type { ActStep } from './draft.ts';
import { actsOf, isCounted } from './actions.ts';
import { change, setUnit } from './change.ts';
import { has, type Fighter } from './fighter.ts';
import { unsettled, type RollAsk } from './matter.ts';
import {
	calm,
	changeState,
	describeChange,
	fitState,
	freshState,
	isOut,
	PlayState,
	type PlayProfile,
	type StatePatch
} from './state.ts';
import {
	combatantOf,
	currentUnit,
	emptyFight,
	fighterKey,
	fighterOf,
	FightError,
	isActive,
	list,
	membersOf,
	roundOver,
	sentence,
	SIDE_NAMES,
	unitOf,
	upIn,
	upNext,
	type Acts,
	type Combatant,
	type Fight,
	type Loading,
	type Reveal,
	type Side
} from './table.ts';

/** What a Joker brings: Bennies, and with Power Surge the Power Points it comes to (p. 48). */
type Jokers = { bennies: string[]; pool: number; surge?: Record<string, number> };
type Fighters = Record<string, Fighter>;

export type StepBody =
	| {
			type: 'join';
			combatants: Joined[];
			units: { id: string; name: string }[];
			fighters?: Fighters;
	  }
	| { type: 'leave'; ids: string[] }
	| { type: 'side'; id: string; side: Side }
	| { type: 'rename'; id: string; name: string }
	| { type: 'sheet'; ids: string[]; version: number; profile: PlayProfile; fighter?: Fighter }
	| { type: 'unit'; ids: string[]; unit: { id: string; name: string } }
	| ({
			type: 'deal';
			cards: Record<string, Card>;
			spare: { from: string; card: Card }[];
			used: Card[];
	  } & Jokers)
	| ({ type: 'card'; unit: string; card: Card; used: Card[]; paidBy?: string } & Jokers)
	| ({ type: 'give'; from: string; card: Card; unit?: string } & Jokers)
	/** `unit` is the turn that ends, or whoever's it is; `by` is whose player ended it. */
	| { type: 'next'; unit?: string; by?: string }
	/** `by` is whose player went on Hold. */
	| { type: 'hold'; unit: string; by?: string }
	| { type: 'go'; unit: string }
	| { type: 'change'; id: string; patch: StatePatch; acts?: Acts; loading?: Loading }
	| { type: 'actions'; id: string; acts: Acts }
	| { type: 'pool'; n: number }
	| { type: 'session'; pool: number }
	| ActStep
	| { type: 'share'; on: boolean }
	| { type: 'light'; light: number }
	| { type: 'cold'; ids: string[]; cold: boolean }
	| { type: 'seen'; who: Seen[] }
	/** Another map, or none; nobody is on it yet. */
	| { type: 'map'; map: FightMap | null }
	| { type: 'mapseen'; on: boolean }
	| { type: 'paint'; runs: Run[]; paint: Paint }
	/** Who is where from now on; without a place it is off the map. */
	| { type: 'place'; who: Placed[] }
	| { type: 'note' }
	| { type: 'end' };
/** A combatant as a step has it: one saved before fights rolled attacks lacks what is newer. */
type Newer = 'used' | 'posture' | 'boosts' | 'owes' | 'gained' | 'shown' | 'reveal';
type Joined = Omit<Combatant, Newer> & Partial<Pick<Combatant, Newer>>;

/** What players see of one combatant from now on; what is left out stays as it was. */
export interface Seen {
	id: string;
	shown?: boolean;
	alias?: string;
	reveal?: Reveal[];
}

export interface Placed {
	id: string;
	at?: Spot;
}

/** A step as saved, with what it did in words. */
export type Step = StepBody & { text: string };

// ---- applying steps -------------------------------------------------------------

const giveBennies = (f: Fight, j: Jokers): Fight => ({
	...f,
	pool: f.pool + j.pool,
	combatants: f.combatants.map((c) => {
		// Two Jokers in a round name everyone twice.
		const n = j.bennies.filter((id) => id === c.id).length;
		const powerPoints = j.surge?.[c.id] ?? c.state.powerPoints;
		if (!n && powerPoints === c.state.powerPoints) return c;
		return {
			...c,
			state: { ...c.state, bennies: Math.min(99, c.state.bennies + n), powerPoints }
		};
	})
});

/** Bring up the next card when it is nobody's turn. */
function settle(f: Fight): Fight {
	const turns = f.turns.filter((t) => f.units.some((u) => u.id === t));
	if (turns.length || !f.round) return { ...f, turns };
	const next = upNext(f);
	return next ? begin({ ...f, turns: [next.id] }, next.id) : { ...f, turns: [] };
}

/** Its turn begins: whoever was Defending no longer is, unless it Defends again (SWADE p. 100). */
const begin = (f: Fight, unit: string): Fight => ({
	...f,
	combatants: f.combatants.map((c) =>
		c.unit === unit && c.posture.includes('defend')
			? { ...c, posture: c.posture.filter((p) => p !== 'defend') }
			: c
	)
});

/** Drop turns nobody acts on any more. */
const prune = (f: Fight): Fight =>
	settle({ ...f, units: f.units.filter((u) => f.combatants.some((c) => c.unit === u.id)) });

/** What runs out at the end of a combatant's own turn (SWADE p. 100). */
function endTurn(c: Combatant): Combatant {
	const lasts = (flag: string) => c.fresh.includes(flag);
	return {
		...c,
		fresh: [],
		boosts: [],
		state: {
			...c.state,
			distracted: c.state.distracted && lasts('distracted'),
			vulnerable: c.state.vulnerable && lasts('vulnerable'),
			conditions: c.state.conditions.flatMap((x) =>
				x.turns === undefined ? [x] : x.turns > 1 ? [{ ...x, turns: x.turns - 1 }] : []
			)
		}
	};
}

/** Steps that move the fight on, and so clear whatever attack or roll was on the table. */
const MOVES_ON = ['next', 'hold', 'go', 'deal', 'leave', 'sheet', 'session', 'end'];

function offMap(c: Combatant): Combatant {
	if (!c.at) return c;
	const { at: _, ...rest } = c;
	return rest;
}

/** With none of its actions used. */
function rested(c: Combatant): Combatant {
	if (!c.acts) return c;
	const { acts: _, ...rest } = c;
	return rest;
}

export function apply(f: Fight, step: StepBody): Fight {
	const next = applyStep(f, step);
	return next.matter && movesOn(f, step) ? { ...next, matter: null } : next;
}

/** A turn that ends beneath one that interrupted it, or is over already, leaves the table alone. */
const movesOn = (f: Fight, step: StepBody | Ask): boolean =>
	MOVES_ON.includes(step.type) &&
	!(step.type === 'next' && step.unit !== undefined && step.unit !== f.turns.at(-1)) &&
	!(step.type === 'hold' && step.by !== undefined && step.unit !== f.turns.at(-1));

function applyStep(f: Fight, step: StepBody): Fight {
	switch (step.type) {
		case 'join':
			return {
				...f,
				fighters: { ...f.fighters, ...step.fighters },
				units: [
					...f.units,
					...step.units
						.filter((u) => !f.units.some((x) => x.id === u.id))
						.map((u) => ({ ...u, card: null, hold: false, done: false }))
				],
				combatants: [
					...f.combatants,
					// A state saved before a field was added reads with that field empty.
					...step.combatants.map((c) => ({
						used: {},
						posture: [],
						boosts: [],
						owes: [],
						gained: {},
						// Nobody is shown to players by accident: a foe waits for the GM to say so.
						shown: c.profile.kind === 'pc',
						reveal: [],
						...c,
						state: PlayState.parse(c.state)
					}))
				]
			};
		case 'leave':
			return prune({
				...f,
				combatants: f.combatants.filter((c) => !step.ids.includes(c.id)),
				spare: f.spare.filter((s) => !step.ids.includes(s.from))
			});
		case 'side':
			return {
				...f,
				combatants: f.combatants.map((c) => (c.id === step.id ? { ...c, side: step.side } : c))
			};
		case 'rename':
			return {
				...f,
				combatants: f.combatants.map((c) => (c.id === step.id ? { ...c, name: step.name } : c)),
				units: f.units.map((u) => {
					const [only, ...rest] = membersOf(f, u.id);
					return only?.id === step.id && !rest.length ? { ...u, name: step.name } : u;
				})
			};
		case 'sheet':
			return {
				...f,
				fighters: step.fighter
					? {
							...f.fighters,
							...Object.fromEntries(
								f.combatants
									.filter((c) => step.ids.includes(c.id))
									.map((c) => [fighterKey({ ...c, version: step.version }), step.fighter!])
							)
						}
					: f.fighters,
				combatants: f.combatants.map((c) =>
					step.ids.includes(c.id)
						? {
								...c,
								version: step.version,
								profile: step.profile,
								state: fitState(c.state, step.profile)
							}
						: c
				)
			};
		case 'unit': {
			const from = f.units.find(
				(u) => u.id === f.combatants.find((c) => step.ids.includes(c.id))?.unit
			);
			const units = f.units.some((u) => u.id === step.unit.id)
				? f.units
				: [
						...f.units,
						// Split off from a group, it goes on acting on the group's card.
						{
							...step.unit,
							card: from?.card ?? null,
							hold: from?.hold ?? false,
							done: from?.done ?? false
						}
					];
			return prune({
				...f,
				units,
				combatants: f.combatants.map((c) =>
					step.ids.includes(c.id) ? { ...c, unit: step.unit.id } : c
				)
			});
		}
		case 'deal': {
			const dealt: Fight = {
				...f,
				round: f.round + 1,
				used: step.used,
				shuffle: [...Object.values(step.cards), ...step.spare.map((s) => s.card)].some(isJoker),
				turns: [],
				spare: step.spare,
				// What can be done once a round can be done again.
				combatants: f.combatants
					.map(rested)
					.map((c) => (Object.keys(c.used).length ? { ...c, used: {} } : c)),
				units: f.units.map((u) => ({
					...u,
					card: step.cards[u.id] ?? null,
					// Whoever is on Hold stays so, without a card (SWADE p. 102).
					hold: u.hold && !step.cards[u.id],
					done: false
				}))
			};
			return settle(giveBennies(dealt, step));
		}
		case 'card': {
			const paid = step.paidBy;
			/** Dealt in again after its turn, it has another. */
			const again = unitOf(f, step.unit).done;
			const next = giveBennies(
				{
					...setUnit(f, step.unit, { card: step.card, hold: false, done: false }),
					used: step.used,
					shuffle: f.shuffle || isJoker(step.card),
					pool: paid === 'pool' ? f.pool - 1 : f.pool,
					combatants: f.combatants
						.map((c) =>
							c.id === paid ? { ...c, state: { ...c.state, bennies: c.state.bennies - 1 } } : c
						)
						.map((c) => (again && c.unit === step.unit ? rested(c) : c))
				},
				step
			);
			return reorder(next);
		}
		case 'give': {
			const spare = [...f.spare];
			spare.splice(
				spare.findIndex((s) => s.from === step.from && s.card === step.card),
				1
			);
			const next = giveBennies({ ...f, spare }, step);
			if (!step.unit) return next;
			return reorder(setUnit(next, step.unit, { card: step.card, hold: false, done: false }));
		}
		case 'next': {
			const unit = step.unit ?? f.turns.at(-1);
			if (!unit || !f.turns.includes(unit)) return f;
			return settle({
				...setUnit(f, unit, { done: true, hold: false }),
				turns: f.turns.filter((t) => t !== unit),
				combatants: f.combatants.map((c) => (c.unit === unit ? endTurn(c) : c))
			});
		}
		case 'hold':
			return settle({
				...setUnit(f, step.unit, { hold: true, ...(step.by ? { done: false } : {}) }),
				turns: f.turns.filter((t) => t !== step.unit)
			});
		case 'go':
			return begin(
				{
					...setUnit(f, step.unit, { hold: false }),
					turns: [...f.turns.filter((t) => t !== step.unit), step.unit]
				},
				step.unit
			);
		case 'change':
			return change(f, {
				id: step.id,
				patch: step.patch,
				...(step.acts ? { acts: step.acts } : {}),
				...(step.loading ? { loading: step.loading } : {})
			});
		case 'actions':
			return change(f, { id: step.id, acts: step.acts });
		case 'act':
			return {
				...step.changes.reduce((g, c) => change(g, c, true), f),
				matter: step.matter,
				...(step.pool === undefined ? {} : { pool: step.pool })
			};
		case 'share':
			return { ...f, shared: step.on };
		case 'light':
			return { ...f, light: step.light };
		case 'cold':
			return {
				...f,
				combatants: f.combatants.map((c) =>
					step.ids.includes(c.id) ? { ...c, cold: step.cold } : c
				)
			};
		case 'seen':
			return {
				...f,
				combatants: f.combatants.map((c) => {
					const to = step.who.find((x) => x.id === c.id);
					return to ? { ...c, ...to } : c;
				})
			};
		case 'map': {
			const { map: _, mapShown: __, ...rest } = f;
			return {
				...rest,
				...(step.map ? { map: step.map } : {}),
				combatants: f.combatants.map(offMap)
			};
		}
		case 'mapseen':
			return { ...f, mapShown: step.on };
		case 'paint':
			return f.map ? { ...f, map: paintMap(f.map, step.runs, step.paint) } : f;
		case 'place':
			return {
				...f,
				combatants: f.combatants.map((c) => {
					const to = step.who.find((x) => x.id === c.id);
					if (!to) return c;
					return to.at ? { ...c, at: to.at } : offMap(c);
				})
			};
		case 'pool':
			return { ...f, pool: step.n };
		case 'session':
			return {
				...f,
				pool: step.pool,
				combatants: f.combatants.map((c) => ({
					...c,
					state: { ...c.state, bennies: c.profile.bennies }
				}))
			};
		case 'end':
			return {
				...f,
				ended: true,
				turns: [],
				combatants: f.combatants.map((c) => ({
					...c,
					fresh: [],
					posture: [],
					boosts: [],
					state: calm(c.state)
				}))
			};
		case 'note':
			return f;
	}
}

/**
 * Before anyone has finished a turn, new cards change who goes first. Later, the one whose turn it
 * is keeps it.
 */
function reorder(f: Fight): Fight {
	const started = f.units.some((u) => u.done || u.hold) || f.turns.length > 1;
	return settle(started ? f : { ...f, turns: [] });
}

export const replay = (steps: readonly StepBody[]): Fight => steps.reduce(apply, emptyFight());

// ---- planning steps ---------------------------------------------------------------

export interface Joiner {
	characterId: string;
	version: number;
	profile: PlayProfile;
	/** What it fights with, for the app to roll its attacks. */
	fighter?: Fighter;
	side: Side;
	count: number;
	keep: boolean;
	/** What it has been through already; unhurt when absent. */
	state?: PlayState;
}

export type Ask =
	| { type: 'join'; who: Joiner[] }
	| { type: 'leave'; ids: string[] }
	| { type: 'side'; id: string; side: Side }
	| { type: 'rename'; id: string; name: string }
	| {
			type: 'sheet';
			characterId: string;
			version: number;
			profile: PlayProfile;
			fighter?: Fighter;
	  }
	/** Act on another turn's card, or on one of its own. */
	| { type: 'unit'; ids: string[]; with?: string }
	/** `typed` holds cards dealt by hand, by turn; the rest come off the deck. */
	| { type: 'deal'; typed?: Record<string, Card> }
	/** A new card: bought with a Benny (the best of all is kept), or as the GM says. */
	| { type: 'card'; unit: string; typed?: Card; paidBy?: string }
	/** Forewarning: a foe's card is thrown back and another drawn (HC p. 61). */
	| { type: 'forewarn'; by: string; unit: string; typed?: Card }
	| RollAsk
	/** A Tactician's card, to a turn or to the discards. */
	| { type: 'give'; from: string; card: Card; unit?: string }
	/**
	 * End a turn: `unit` is the one meant, so that a late press never ends the one after it. With `by`,
	 * a player ends their own, whatever has become of it since they looked: see `playerAsk`.
	 */
	| { type: 'next'; unit?: string; by?: string }
	/** With `by`, a player holds a turn that they still see as theirs. */
	| { type: 'hold'; unit: string; by?: string }
	| { type: 'go'; unit: string }
	/** `said` is what it was done for, when that is known. */
	| {
			type: 'change';
			id: string;
			patch: StatePatch;
			said?: string;
			/** How many actions it took, if it is done in a turn; or how the count is afterwards. */
			cost?: number;
			acts?: Acts;
			loading?: Loading;
	  }
	/**
	 * How many actions it means to take, and one used or handed back. A player's comes with `acts`,
	 * worked out from the turn they see.
	 */
	| { type: 'actions'; id: string; of?: number; used?: 1 | -1; acts?: Acts; said?: string }
	| { type: 'pool'; n: number }
	| { type: 'session'; pool: number }
	/** Let players follow the fight, or stop. */
	| { type: 'share'; on: boolean }
	/** The light everyone fights in. */
	| { type: 'light'; light: number }
	/** Whether thermal sights find them. */
	| { type: 'cold'; ids: string[]; cold: boolean }
	/** Show these to players, each lot under the name the GM gives it. */
	| { type: 'show'; who: { ids: string[]; name?: string }[] }
	| { type: 'hide'; ids: string[] }
	/** Another name for players to know it by. */
	| { type: 'known'; id: string; name: string }
	/** What else players see of them: this and no more. */
	| { type: 'reveal'; ids: string[]; what: Reveal[] }
	/** Fight on this map from now on, or on none. */
	| { type: 'map'; map: FightMap | null }
	/** Let players see the map, or stop. */
	| { type: 'mapseen'; on: boolean }
	| { type: 'paint'; runs: Run[]; paint: Paint }
	/** Put these on the map or move them there. More than one spread out from the square. */
	| { type: 'place'; ids: string[]; at: Spot }
	| { type: 'unplace'; ids: string[] }
	| { type: 'note'; text: string }
	| { type: 'end' };

export interface Chances {
	/** A shuffled deck. */
	deck: () => Card[];
	id: () => string;
	/** One throw of a die with this many sides. */
	die: (sides: number) => number;
}

/** Joker's Wild (SWADE p. 89): who gains a Benny when `unit` is dealt one. */
function jokersWild(f: Fight, unit: string): Jokers {
	const members = upIn(f, unit);
	const surge = Object.fromEntries(
		members.flatMap((c) => {
			const x = f.fighters[fighterKey(c)];
			const now = Math.min(c.state.powerPoints + 10, c.profile.powerPoints);
			return x && has(x, 'power-surge') && now > c.state.powerPoints ? [[c.id, now]] : [];
		})
	);
	return { ...bennies(f, members), ...(Object.keys(surge).length ? { surge } : {}) };
}
function bennies(f: Fight, members: Combatant[]): Jokers {
	const fighters = f.combatants.filter((c) => !c.state.dead);
	if (members.some((c) => c.profile.kind === 'pc'))
		return { pool: 0, bennies: fighters.filter((c) => c.profile.kind === 'pc').map((c) => c.id) };
	if (members.some((c) => c.side === 'foes'))
		return {
			pool: 1,
			bennies: fighters
				.filter((c) => c.side === 'foes' && c.profile.wildCard && c.profile.kind !== 'pc')
				.map((c) => c.id)
		};
	return { pool: 0, bennies: [] };
}

function jokerText(f: Fight, j: Jokers): string {
	const names = f.combatants.filter((c) => j.bennies.includes(c.id)).map((c) => c.name);
	const surges = Object.entries(j.surge ?? {}).map(
		([id, n]) => `Power Surge: ${combatantOf(f, id).name} is back to ${n} Power Points.`
	);
	return sentence(
		j.pool || names.length
			? `Joker's Wild: a Benny for ${list([...(j.pool ? ["the GM's pool"] : []), ...names])}.`
			: '',
		...surges
	);
}

/** The Edges that bear on a turn's card: those of anyone in it who is up to using them. */
function traitsOf(f: Fight, unit: string): CardTraits {
	const able = upIn(f, unit).filter((c) => !c.state.incapacitated);
	return {
		extraCards: Math.max(0, ...able.map((c) => c.profile.extraCards)),
		quick: able.some((c) => c.profile.quick),
		hesitant: able.length > 0 && able.every((c) => c.profile.hesitant)
	};
}

/** Turn what is asked for into a step, or say why it cannot be. */
export function plan(f: Fight, ask: Ask, chance: Chances): Step {
	if (f.ended && ask.type !== 'note') throw new FightError('This fight is over.');
	if (movesOn(f, ask) && unsettled(f.matter))
		throw new FightError('Finish what is on the table first, or close it.');
	const body = planBody(f, ask, chance);
	return { ...body, text: body.text ?? '' };
}

function planBody(f: Fight, ask: Ask, chance: Chances): StepBody & { text: string } {
	switch (ask.type) {
		case 'join':
			return planJoin(f, ask.who, chance);
		case 'leave': {
			const names = ask.ids.map((id) => combatantOf(f, id).name);
			if (!names.length) throw new FightError('Say who leaves.');
			return { ...ask, text: `${list(names)} left the fight.` };
		}
		case 'side':
			return { ...ask, text: `${combatantOf(f, ask.id).name}: ${SIDE_NAMES[ask.side]}.` };
		case 'rename': {
			const name = ask.name.trim().slice(0, 120);
			if (!name) throw new FightError('Give a name.');
			return { ...ask, name, text: `${combatantOf(f, ask.id).name} is now ${name}.` };
		}
		case 'sheet': {
			const who = f.combatants.filter((c) => c.characterId === ask.characterId);
			const ids = who.map((c) => c.id);
			const lost = who.flatMap((c) => {
				const text = describeChange(c.state, fitState(c.state, ask.profile), ask.profile);
				return text ? [`${c.name}: ${text}.`] : [];
			});
			if (!ids.length) throw new FightError('That character is not in the fight.');
			return {
				type: 'sheet',
				ids,
				version: ask.version,
				profile: ask.profile,
				...(ask.fighter ? { fighter: ask.fighter } : {}),
				text: sentence(
					`${ask.profile.name} now fights with version ${ask.version} of the sheet.`,
					...lost
				)
			};
		}
		case 'unit': {
			const who = ask.ids.map((id) => combatantOf(f, id));
			if (!who.length) throw new FightError('Say who changes turns.');
			const names = list(who.map((c) => c.name));
			if (ask.with) {
				const to = unitOf(f, ask.with);
				return {
					type: 'unit',
					ids: ask.ids,
					unit: { id: to.id, name: to.name },
					text: `${names} now ${who.length > 1 ? 'act' : 'acts'} with ${to.name}.`
				};
			}
			return {
				type: 'unit',
				ids: ask.ids,
				unit: { id: chance.id(), name: names },
				text: `${names} now ${who.length > 1 ? 'act on their' : 'acts on its'} own card.`
			};
		}
		case 'deal':
			return planDeal(f, ask.typed ?? {}, chance);
		case 'card':
			return planCard(f, ask, chance);
		case 'forewarn':
			return planForewarn(f, ask, chance);
		case 'give': {
			if (!f.spare.some((s) => s.from === ask.from && s.card === ask.card))
				throw new FightError('That card has been used.');
			const from = combatantOf(f, ask.from).name;
			if (!ask.unit)
				return {
					...ask,
					pool: 0,
					bennies: [],
					text: `${from} discarded the ${cardText(ask.card)}.`
				};
			const unit = unitOf(f, ask.unit);
			if (unit.done) throw new FightError(`${unit.name} has already acted this round.`);
			const j: Jokers = isJoker(ask.card) ? jokersWild(f, ask.unit) : { pool: 0, bennies: [] };
			return {
				...ask,
				...j,
				text: sentence(`${from} gave ${unit.name} the ${cardText(ask.card)}.`, jokerText(f, j))
			};
		}
		case 'next': {
			const unit = ask.by && ask.unit ? unitOf(f, ask.unit) : currentUnit(f);
			if (!unit) throw new FightError('Nobody is acting: deal the next round.');
			if (ask.unit && ask.unit !== unit.id)
				throw new FightError(`${unitOf(f, ask.unit).name} is not acting now.`);
			if (!f.turns.includes(unit.id))
				return { ...ask, text: `${unit.name} finished: that turn had passed already.` };
			const after = apply(f, ask);
			const ends = membersOf(f, unit.id).flatMap((c) => {
				const text = describeChange(c.state, combatantOf(after, c.id).state, c.profile);
				return text ? [`${c.name}: ${text}.`] : [];
			});
			return { ...ask, text: sentence(`${unit.name} finished.`, ...ends) };
		}
		case 'hold': {
			const unit = unitOf(f, ask.unit);
			if (unit.hold) throw new FightError(`${unit.name} is already on Hold.`);
			if (!ask.by && (unit.done || !unit.card))
				throw new FightError(`${unit.name} has no turn to hold this round.`);
			if (upIn(f, unit.id).every((c) => c.state.shaken || c.state.stunned || c.state.incapacitated))
				throw new FightError('Nobody Shaken or Stunned can go on Hold (SWADE p. 102).');
			return { ...ask, text: `${unit.name} went on Hold.` };
		}
		case 'go': {
			const unit = unitOf(f, ask.unit);
			if (!f.round) throw new FightError('Deal the first round.');
			if (unit.done) throw new FightError(`${unit.name} has already acted this round.`);
			if (!unit.card && !unit.hold) throw new FightError(`${unit.name} has no card this round.`);
			if (!isActive(f, unit.id)) throw new FightError(`${unit.name} is out of the fight.`);
			const now = currentUnit(f);
			if (now?.id === unit.id) throw new FightError(`It is already ${unit.name}'s turn.`);
			return {
				...ask,
				text: `${unit.name} acted${unit.hold ? ' from Hold' : ''}${now ? `, before ${now.name} finished` : ''}.`
			};
		}
		case 'change': {
			const c = combatantOf(f, ask.id);
			const text = describeChange(c.state, changeState(c.state, ask.patch, c.profile), c.profile);
			if (!text && !ask.acts) throw new FightError('Nothing changed.');
			const had = actsOf(c);
			const acts =
				ask.acts ??
				(ask.cost && isCounted(f, c) ? { ...had, spent: had.spent + ask.cost } : undefined);
			return {
				type: 'change',
				id: ask.id,
				patch: ask.patch,
				...(acts ? { acts } : {}),
				...(ask.loading ? { loading: ask.loading } : {}),
				text: `${c.name}${ask.said ? ` ${ask.said}` : ''}${text ? `: ${text}` : ''}.`
			};
		}
		case 'actions': {
			const c = combatantOf(f, ask.id);
			if (!ask.acts && !isCounted(f, c)) throw new FightError(`It is not ${c.name}'s turn.`);
			const had = actsOf(c);
			const acts = ask.acts ?? {
				...had,
				of: ask.of ?? had.of,
				spent: Math.max(0, had.spent + (ask.used ?? 0))
			};
			if (acts.of === had.of && acts.spent === had.spent && acts.move === had.move)
				throw new FightError('Nothing changed.');
			return {
				type: 'actions',
				id: ask.id,
				acts,
				text: `${c.name} ${ask.said ?? (acts.of === had.of ? (acts.spent > had.spent ? 'used an action' : 'got an action back') : `takes ${acts.of} ${acts.of === 1 ? 'action' : 'actions'} this turn`)}: ${acts.spent} of ${acts.of} used.`
			};
		}
		case 'pool':
			if (!Number.isInteger(ask.n) || ask.n < 0 || ask.n > 99)
				throw new FightError('Give a number of Bennies from 0 to 99.');
			return {
				...ask,
				text: f.combatants.length
					? `The GM's Bennies ${f.pool} to ${ask.n}.`
					: `Bennies for the GM: ${ask.n}.`
			};
		case 'session':
			if (!Number.isInteger(ask.pool) || ask.pool < 0 || ask.pool > 99)
				throw new FightError('Give a number of Bennies from 0 to 99.');
			return { ...ask, text: `A new session: Bennies start again, ${ask.pool} for the GM.` };
		case 'share':
			if (f.shared === ask.on) throw new FightError('Nothing changed.');
			return {
				...ask,
				text: ask.on ? 'Players can follow the fight.' : 'Players can no longer follow the fight.'
			};
		case 'light': {
			if (!LIGHTS.some((l) => l.value === ask.light)) throw new FightError('Pick a light.');
			if (f.light === ask.light) throw new FightError('Nothing changed.');
			return { ...ask, text: `The light is now: ${lightName(ask.light)}.` };
		}
		case 'cold': {
			const who = ask.ids.map((id) => combatantOf(f, id)).filter((c) => isCold(f, c) !== ask.cold);
			if (!who.length) throw new FightError('Nothing changed.');
			return {
				type: 'cold',
				ids: who.map((c) => c.id),
				cold: ask.cold,
				text: `${list(who.map((c) => c.name))}: ${ask.cold ? 'cold' : 'warm'} to thermal sights.`
			};
		}
		case 'map': {
			if (!ask.map) {
				if (!f.map) throw new FightError('There is no map.');
				return { type: 'map', map: null, text: 'The map was put away.' };
			}
			const { name, w, h } = ask.map;
			return {
				type: 'map',
				map: ask.map,
				text: `The map${name ? ` “${name}”` : ''} was laid out: ${w} × ${h} squares.`
			};
		}
		case 'mapseen':
			if (!f.map) throw new FightError('There is no map.');
			if (Boolean(f.mapShown) === ask.on) throw new FightError('Nothing changed.');
			return { ...ask, text: ask.on ? 'Players see the map.' : 'Players no longer see the map.' };
		case 'paint': {
			if (!f.map) throw new FightError('There is no map.');
			const next = paintMap(f.map, ask.runs, ask.paint);
			if (JSON.stringify(next) === JSON.stringify(f.map)) throw new FightError('Nothing changed.');
			return { ...ask, text: 'The ground on the map was changed.' };
		}
		case 'place':
			return planPlace(f, ask.ids, ask.at);
		case 'unplace': {
			const who = ask.ids.map((id) => combatantOf(f, id)).filter((c) => c.at);
			if (!who.length) throw new FightError('They are not on the map.');
			return {
				type: 'place',
				who: who.map((c) => ({ id: c.id })),
				text: `${list(who.map((c) => c.name))} ${who.length > 1 ? 'were' : 'was'} taken off the map.`
			};
		}
		case 'show':
			return planShow(f, ask.who);
		case 'hide': {
			const who = ask.ids.map((id) => combatantOf(f, id)).filter((c) => c.shown);
			if (!who.length) throw new FightError('Players do not see them now.');
			return {
				type: 'seen',
				who: who.map((c) => ({ id: c.id, shown: false })),
				text: `Players no longer see ${list(who.map((c) => c.name))}.`
			};
		}
		case 'known': {
			const c = combatantOf(f, ask.id);
			if (!c.shown) throw new FightError(`Show ${c.name} to players first.`);
			const name = ask.name.trim().slice(0, 120);
			if (!name) throw new FightError('Give a name.');
			const [alias] = names(name, 1, knownNames(f, c.id));
			return {
				type: 'seen',
				who: [{ id: c.id, alias: alias! }],
				text: `Players know ${c.name} as ${alias}.`
			};
		}
		case 'reveal': {
			const who = ask.ids.map((id) => combatantOf(f, id));
			if (!who.length) throw new FightError('Say whose.');
			const reveal = [...new Set(ask.what)];
			return {
				type: 'seen',
				who: who.map((c) => ({ id: c.id, reveal })),
				text: `Players ${reveal.length ? `see the ${list(reveal.map((r) => REVEAL_NAMES[r]))}` : 'see nothing more'} of ${list(who.map((c) => c.name))}.`
			};
		}
		case 'note': {
			const text = ask.text.trim().slice(0, 1000);
			if (!text) throw new FightError('Write the note first.');
			return { type: 'note', text };
		}
		case 'end':
			return { ...ask, text: 'The fight ended.' };
		default:
			return planRoll(f, ask, chance.die);
	}
}

const REVEAL_NAMES: Record<Reveal, string> = {
	wounds: 'Wounds and Fatigue',
	parry: 'Parry',
	toughness: 'Toughness'
};

/** Names players already have for someone, but for this one. */
const knownNames = (f: Fight, but?: string) =>
	new Set(
		f.combatants
			.filter((c) => c.id !== but)
			.flatMap((c) => c.alias ?? (c.profile.kind === 'pc' ? [c.profile.name] : []))
	);

/**
 * So many names from one, numbered from those players know already. The GM's own numbers would
 * tell of whoever is still hidden: "Regular 3" says that there are two more.
 */
function names(base: string, count: number, taken: Set<string>): string[] {
	if (count === 1 && !taken.has(base) && !taken.has(`${base} 1`)) return [base];
	const out: string[] = [];
	for (let n = taken.has(base) ? 2 : 1; out.length < count; n++)
		if (!taken.has(`${base} ${n}`)) out.push(`${base} ${n}`);
	return out;
}

/** Nobody's sheet names it for players: without a name from the GM it is only a foe. */
export const UNNAMED: Record<Side, string> = { heroes: 'Ally', foes: 'Foe', others: 'Someone' };

function planShow(f: Fight, lots: { ids: string[]; name?: string }[]): StepBody & { text: string } {
	const who = new Map<string, Seen>();
	const taken = knownNames(f);
	const said: string[] = [];
	for (const lot of lots) {
		const all = [...new Set(lot.ids)]
			.map((id) => combatantOf(f, id))
			.filter((c) => !c.shown && !who.has(c.id));
		// One that players have met keeps the name they know.
		const fresh = all.filter((c) => !c.alias && c.profile.kind !== 'pc');
		const given = lot.name?.trim().slice(0, 120);
		const aliases = new Map<string, string>();
		for (const base of new Set(fresh.map((c) => given || UNNAMED[c.side]))) {
			const some = fresh.filter((c) => (given || UNNAMED[c.side]) === base);
			names(base, some.length, taken).forEach((n, i) => {
				taken.add(n);
				aliases.set(some[i]!.id, n);
			});
		}
		for (const c of all) {
			const alias = aliases.get(c.id);
			who.set(c.id, { id: c.id, shown: true, ...(alias ? { alias } : {}) });
			const known = alias ?? c.alias ?? c.name;
			said.push(known === c.name ? c.name : `${c.name} as ${known}`);
		}
	}
	if (!who.size) throw new FightError('Players see them already.');
	return { type: 'seen', who: [...who.values()], text: `Players now see ${list(said)}.` };
}

function planPlace(f: Fight, ids: string[], at: Spot): StepBody & { text: string } {
	if (!f.map) throw new FightError('There is no map.');
	const who = [...new Set(ids)].map((id) => combatantOf(f, id));
	if (!who.length) throw new FightError('Say who.');
	const names = list(who.map((c) => c.name));
	const [only, ...more] = who;
	if (!more.length) {
		const had = only!.at;
		// It is as large as it was, unless that is what changes.
		const size = at.size ?? had?.size ?? 1;
		const to: Spot = { x: at.x, y: at.y, ...(size > 1 ? { size } : {}) };
		if (!fits(f.map, to)) throw new FightError('That is off the map.');
		if (had && had.x === to.x && had.y === to.y && had.size === to.size)
			throw new FightError('Nothing changed.');
		return {
			type: 'place',
			who: [{ id: only!.id, at: to }],
			text: `${names} ${had ? 'moved' : 'was put'} on the map.`
		};
	}
	const taken = f.combatants.flatMap((c) => (c.at && !who.includes(c) ? [c.at] : []));
	const room = roomFor(f.map, taken, { x: at.x, y: at.y }, who.length);
	if (room.length < who.length) throw new FightError('There is no room for all of them.');
	return {
		type: 'place',
		who: who.map((c, i) => ({ id: c.id, at: room[i]! })),
		text: `${names} were put on the map.`
	};
}

function planJoin(f: Fight, who: Joiner[], chance: Chances): StepBody & { text: string } {
	if (!who.length) throw new FightError('Say who joins the fight.');
	const combatants: Combatant[] = [];
	const units: { id: string; name: string }[] = [];
	const said: string[] = [];
	const fighters: Fighters = {};
	for (const j of who) {
		if (j.fighter) fighters[fighterKey(j)] = j.fighter;
		const { name, wildCard } = j.profile;
		if (
			j.keep &&
			f.combatants.concat(combatants).some((c) => c.characterId === j.characterId && c.keep)
		)
			throw new FightError(`${name} is already in this fight.`);
		if (j.keep && j.count > 1) throw new FightError(`There is only one ${name}.`);
		const before = f.combatants
			.concat(combatants)
			.filter((c) => c.characterId === j.characterId).length;
		// Extras of a kind on a side share a card (SWADE p. 92); each Wild Card has its own.
		let shared = wildCard
			? undefined
			: f.combatants
					.concat(combatants)
					.find((c) => c.characterId === j.characterId && c.side === j.side)?.unit;
		for (let i = 1; i <= j.count; i++) {
			const label = j.count > 1 || before ? `${name} ${before + i}` : name;
			let unit = shared;
			if (!unit) {
				unit = chance.id();
				units.push({ id: unit, name: wildCard ? label : name });
				if (!wildCard) shared = unit;
			}
			combatants.push({
				id: chance.id(),
				characterId: j.characterId,
				version: j.version,
				name: label,
				side: j.side,
				keep: j.keep,
				unit,
				profile: j.profile,
				state: j.state ?? freshState(j.profile),
				fresh: [],
				used: {},
				posture: [],
				boosts: [],
				owes: [],
				gained: {},
				shown: j.profile.kind === 'pc',
				reveal: []
			});
		}
		said.push(j.count > 1 ? `${j.count} × ${name}` : name);
	}
	return { type: 'join', combatants, units, fighters, text: `${list(said)} joined the fight.` };
}

function planDeal(
	f: Fight,
	typed: Record<string, Card>,
	chance: Chances
): StepBody & { text: string } {
	if (!roundOver(f)) throw new FightError('Someone has still to act this round.');
	const units = f.units.filter((u) => !u.hold && isActive(f, u.id));
	if (!units.length && !f.units.some((u) => u.hold))
		throw new FightError('There is nobody to deal to.');
	const byHand = units.flatMap((u) => (typed[u.id] ? [typed[u.id]!] : []));
	if (new Set(byHand).size !== byHand.length)
		throw new FightError('The same card is given to two of them.');
	const draw = new Draw(chance.deck(), f.shuffle ? [] : f.used);
	for (const c of byHand) draw.take(c);

	const cards: Record<string, Card> = {};
	const said: string[] = [];
	let given: string[] = [];
	let pool = 0;
	const wild: string[] = [];
	const surge: Record<string, number> = {};
	for (const u of units) {
		const { card, drawn } = typed[u.id]
			? { card: typed[u.id]!, drawn: [typed[u.id]!] }
			: drawCard(draw, traitsOf(f, u.id));
		cards[u.id] = card;
		const others = drawn.filter((c) => c !== card);
		said.push(
			`${u.name} ${cardText(card)}${others.length ? ` (over ${others.map(cardText).join(', ')})` : ''}`
		);
		if (isJoker(card)) {
			const j = jokersWild(f, u.id);
			given = [...given, ...j.bennies];
			pool += j.pool;
			Object.assign(surge, j.surge);
			wild.push(jokerText(f, j));
		}
	}
	const spare = f.combatants
		.filter((c) => c.profile.tactician && !c.state.incapacitated && !c.state.dead)
		.flatMap((c) =>
			Array.from({ length: c.profile.tactician }, () => ({ from: c.id, card: draw.next() }))
		);
	for (const s of spare) said.push(`${combatantOf(f, s.from).name} ${cardText(s.card)} to give`);
	return {
		type: 'deal',
		cards,
		spare,
		used: draw.used,
		bennies: given,
		pool,
		...(Object.keys(surge).length ? { surge } : {}),
		text: sentence(
			`Round ${f.round + 1}: ${said.length ? said.join('; ') : 'everyone is on Hold'}.`,
			...wild
		)
	};
}

function planCard(
	f: Fight,
	ask: Extract<Ask, { type: 'card' }>,
	chance: Chances
): StepBody & { text: string } {
	const unit = unitOf(f, ask.unit);
	if (!f.round) throw new FightError('Deal the first round.');
	const others = f.units.flatMap((u) => (u.id !== unit.id && u.card ? [u.card] : []));
	if (ask.typed && others.includes(ask.typed))
		throw new FightError(`Someone else has the ${cardText(ask.typed)}.`);
	const inPlay = [...others, ...(unit.card ? [unit.card] : []), ...f.spare.map((s) => s.card)];
	const draw = new Draw(chance.deck(), f.used, inPlay);

	let payer = '';
	if (ask.paidBy) {
		// SWADE p. 90 buys cards before anyone acts; the GM may let it be later.
		if (!unit.card) throw new FightError(`${unit.name} has no card to better.`);
		if (unit.done) throw new FightError(`${unit.name} has already acted this round.`);
		if (ask.paidBy === 'pool') {
			if (!f.pool) throw new FightError('The GM has no Bennies left.');
			payer = 'the GM';
		} else {
			const c = combatantOf(f, ask.paidBy);
			if (!c.state.bennies) throw new FightError(`${c.name} has no Bennies left.`);
			payer = c.name;
		}
	}
	// A new arrival is dealt in like anyone else; a bought card has no Edges on it (SWADE p. 90).
	const drawn = ask.typed
		? draw.take(ask.typed)
		: unit.card
			? draw.next()
			: drawCard(draw, traitsOf(f, unit.id)).card;
	const kept = ask.paidBy && unit.card && cardValue(unit.card) > cardValue(drawn);
	const card = kept ? unit.card! : drawn;
	const j: Jokers = isJoker(drawn) ? jokersWild(f, unit.id) : { pool: 0, bennies: [] };
	return {
		type: 'card',
		unit: unit.id,
		card,
		used: draw.used,
		...(ask.paidBy ? { paidBy: ask.paidBy } : {}),
		...j,
		text: sentence(
			payer
				? `${payer.replace(/^t/, 'T')} spent a Benny on a card for ${unit.name}: ${cardText(drawn)}${kept ? `, and kept the ${cardText(card)}` : ''}.`
				: `${unit.name} has the ${cardText(card)}.`,
			jokerText(f, j)
		)
	};
}

/**
 * Forewarning (HC p. 61): once a foe has its card, with every Edge accounted for, a Benny makes it
 * discard that card and draw one more, whatever it is. Never a Joker.
 */
function planForewarn(
	f: Fight,
	ask: Extract<Ask, { type: 'forewarn' }>,
	chance: Chances
): StepBody & { text: string } {
	const by = combatantOf(f, ask.by);
	const unit = unitOf(f, ask.unit);
	if (!has(fighterOf(f, by), 'forewarning'))
		throw new FightError(`${by.name} does not have Forewarning.`);
	if (by.state.incapacitated || by.state.dead)
		throw new FightError(`${by.name} is out of the fight.`);
	if (!by.state.bennies) throw new FightError(`${by.name} has no Bennies left.`);
	if (!unit.card) throw new FightError(`${unit.name} has no card.`);
	if (unit.done) throw new FightError(`${unit.name} has already acted this round.`);
	if (isJoker(unit.card)) throw new FightError('Forewarning never takes a Joker (HC p. 61).');
	if (membersOf(f, unit.id).some((c) => c.side === by.side))
		throw new FightError('Forewarning is for foes.');
	const others = f.units.flatMap((u) => (u.id !== unit.id && u.card ? [u.card] : []));
	if (ask.typed && (others.includes(ask.typed) || ask.typed === unit.card))
		throw new FightError(`The ${cardText(ask.typed)} is already out.`);
	const draw = new Draw(chance.deck(), f.used, [
		...others,
		unit.card,
		...f.spare.map((s) => s.card)
	]);
	const card = ask.typed ? draw.take(ask.typed) : draw.next();
	const j: Jokers = isJoker(card) ? jokersWild(f, unit.id) : { pool: 0, bennies: [] };
	return {
		type: 'card',
		unit: unit.id,
		card,
		used: draw.used,
		paidBy: by.id,
		...j,
		text: sentence(
			`${by.name} spent a Benny on Forewarning: ${unit.name} lost the ${cardText(unit.card)} and drew the ${cardText(card)}.`,
			jokerText(f, j)
		)
	};
}
