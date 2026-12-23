/**
 * A fight as a list of steps. `replay` works out how it stands by applying them in order, so
 * taking the last step off undoes it exactly, and nothing about a fight lives anywhere else.
 *
 * `plan` turns what the GM asks for into a step. Whatever chance decides (the cards) is settled
 * there and written into the step; `apply` only reads it, so a replay never draws again.
 */
import {
	cardText,
	cardValue,
	Draw,
	drawCard,
	isJoker,
	type Card,
	type CardTraits
} from './cards.ts';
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
	ended: false
});

type Jokers = { bennies: string[]; pool: number };

export type StepBody =
	| { type: 'join'; combatants: Combatant[]; units: { id: string; name: string }[] }
	| { type: 'leave'; ids: string[] }
	| { type: 'side'; id: string; side: Side }
	| { type: 'rename'; id: string; name: string }
	| { type: 'sheet'; ids: string[]; version: number; profile: PlayProfile }
	| { type: 'unit'; ids: string[]; unit: { id: string; name: string } }
	| ({
			type: 'deal';
			cards: Record<string, Card>;
			spare: { from: string; card: Card }[];
			used: Card[];
	  } & Jokers)
	| ({ type: 'card'; unit: string; card: Card; used: Card[]; paidBy?: string } & Jokers)
	| ({ type: 'give'; from: string; card: Card; unit?: string } & Jokers)
	| { type: 'next' }
	| { type: 'hold'; unit: string }
	| { type: 'go'; unit: string }
	| { type: 'change'; id: string; patch: StatePatch }
	| { type: 'pool'; n: number }
	| { type: 'session'; pool: number }
	| { type: 'note' }
	| { type: 'end' };

/** A step as saved, with what it did in words. */
export type Step = StepBody & { text: string };

// ---- reading a fight ----------------------------------------------------------

export class FightError extends Error {}

const unitOf = (f: Fight, id: string): Unit => {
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
const upIn = (f: Fight, unit: string) =>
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
const upNext = (f: Fight): Unit | undefined =>
	countdown(f).find((u) => u.card && !u.done && !u.hold && isActive(f, u.id));

/** Everyone who was going to act has. Someone may still be on Hold. */
export const roundOver = (f: Fight) => !f.turns.length && !upNext(f);

// ---- applying steps -------------------------------------------------------------

const giveBennies = (f: Fight, j: Jokers): Fight => ({
	...f,
	pool: f.pool + j.pool,
	combatants: f.combatants.map((c) => {
		// Two Jokers in a round name everyone twice.
		const n = j.bennies.filter((id) => id === c.id).length;
		return n ? { ...c, state: { ...c.state, bennies: Math.min(99, c.state.bennies + n) } } : c;
	})
});

const setUnit = (f: Fight, id: string, change: Partial<Unit>): Fight => ({
	...f,
	units: f.units.map((u) => (u.id === id ? { ...u, ...change } : u))
});

/** Bring up the next card when it is nobody's turn. */
function settle(f: Fight): Fight {
	const turns = f.turns.filter((t) => f.units.some((u) => u.id === t));
	if (turns.length || !f.round) return { ...f, turns };
	const next = upNext(f);
	return { ...f, turns: next ? [next.id] : [] };
}

/** Drop turns nobody acts on any more. */
const prune = (f: Fight): Fight =>
	settle({ ...f, units: f.units.filter((u) => f.combatants.some((c) => c.unit === u.id)) });

/** What runs out at the end of a combatant's own turn (SWADE p. 100). */
function endTurn(c: Combatant): Combatant {
	const lasts = (flag: string) => c.fresh.includes(flag);
	return {
		...c,
		fresh: [],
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

export function apply(f: Fight, step: StepBody): Fight {
	switch (step.type) {
		case 'join':
			return {
				...f,
				units: [
					...f.units,
					...step.units
						.filter((u) => !f.units.some((x) => x.id === u.id))
						.map((u) => ({ ...u, card: null, hold: false, done: false }))
				],
				combatants: [
					...f.combatants,
					// A state saved before a field was added reads with that field empty.
					...step.combatants.map((c) => ({ ...c, state: PlayState.parse(c.state) }))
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
			const next = giveBennies(
				{
					...setUnit(f, step.unit, { card: step.card, hold: false, done: false }),
					used: step.used,
					shuffle: f.shuffle || isJoker(step.card),
					pool: paid === 'pool' ? f.pool - 1 : f.pool,
					combatants: f.combatants.map((c) =>
						c.id === paid ? { ...c, state: { ...c.state, bennies: c.state.bennies - 1 } } : c
					)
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
			const unit = f.turns.at(-1);
			if (!unit) return f;
			return settle({
				...setUnit(f, unit, { done: true, hold: false }),
				turns: f.turns.slice(0, -1),
				combatants: f.combatants.map((c) => (c.unit === unit ? endTurn(c) : c))
			});
		}
		case 'hold':
			return settle({
				...setUnit(f, step.unit, { hold: true }),
				turns: f.turns.filter((t) => t !== step.unit)
			});
		case 'go':
			return {
				...setUnit(f, step.unit, { hold: false }),
				turns: [...f.turns.filter((t) => t !== step.unit), step.unit]
			};
		case 'change': {
			const c = combatantOf(f, step.id);
			const state = changeState(c.state, step.patch, c.profile);
			const mine = f.turns.includes(c.unit);
			const fresh = (['distracted', 'vulnerable'] as const).filter(
				(k) => state[k] && (c.fresh.includes(k) || (mine && !c.state[k]))
			);
			const next = {
				...f,
				combatants: f.combatants.map((x) => (x.id === c.id ? { ...x, state, fresh } : x))
			};
			return loseHold(next, c.unit);
		}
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
				combatants: f.combatants.map((c) => ({ ...c, fresh: [], state: calm(c.state) }))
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

/** Shaken or Stunned on Hold: the Hold and the turn are lost (SWADE p. 102). */
function loseHold(f: Fight, unit: string): Fight {
	const u = f.units.find((x) => x.id === unit);
	const ready = (s: PlayState) => !s.shaken && !s.stunned && !s.incapacitated;
	if (!u?.hold || upIn(f, unit).some((c) => ready(c.state))) return f;
	return setUnit(f, unit, { hold: false, done: true, card: null });
}

export const replay = (steps: readonly StepBody[]): Fight => steps.reduce(apply, emptyFight());

// ---- planning steps ---------------------------------------------------------------

export interface Joiner {
	characterId: string;
	version: number;
	profile: PlayProfile;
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
	| { type: 'sheet'; characterId: string; version: number; profile: PlayProfile }
	/** Act on another turn's card, or on one of its own. */
	| { type: 'unit'; ids: string[]; with?: string }
	/** `typed` holds cards dealt by hand, by turn; the rest come off the deck. */
	| { type: 'deal'; typed?: Record<string, Card> }
	/** A new card: bought with a Benny (the best of all is kept), or as the GM says. */
	| { type: 'card'; unit: string; typed?: Card; paidBy?: string }
	/** A Tactician's card, to a turn or to the discards. */
	| { type: 'give'; from: string; card: Card; unit?: string }
	| { type: 'next' }
	| { type: 'hold'; unit: string }
	| { type: 'go'; unit: string }
	| { type: 'change'; id: string; patch: StatePatch }
	| { type: 'pool'; n: number }
	| { type: 'session'; pool: number }
	| { type: 'note'; text: string }
	| { type: 'end' };

export interface Chances {
	/** A shuffled deck. */
	deck: () => Card[];
	id: () => string;
}

const list = (names: string[]) =>
	names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** Joker's Wild (SWADE p. 89): who gains a Benny when `unit` is dealt one. */
function jokersWild(f: Fight, unit: string): Jokers {
	const members = upIn(f, unit);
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
	if (!j.pool && !j.bennies.length) return '';
	const names = f.combatants.filter((c) => j.bennies.includes(c.id)).map((c) => c.name);
	return `Joker's Wild: a Benny for ${list([...(j.pool ? ["the GM's pool"] : []), ...names])}.`;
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

const sentence = (...parts: string[]) => parts.filter(Boolean).join(' ');

/** Turn what is asked for into a step, or say why it cannot be. */
export function plan(f: Fight, ask: Ask, chance: Chances): Step {
	if (f.ended && ask.type !== 'note') throw new FightError('This fight is over.');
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
			const j = isJoker(ask.card) ? jokersWild(f, ask.unit) : { pool: 0, bennies: [] };
			return {
				...ask,
				...j,
				text: sentence(`${from} gave ${unit.name} the ${cardText(ask.card)}.`, jokerText(f, j))
			};
		}
		case 'next': {
			const unit = currentUnit(f);
			if (!unit) throw new FightError('Nobody is acting: deal the next round.');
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
			if (unit.done || !unit.card)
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
			if (!text) throw new FightError('Nothing changed.');
			return { ...ask, text: `${c.name}: ${text}.` };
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
		case 'note': {
			const text = ask.text.trim().slice(0, 1000);
			if (!text) throw new FightError('Write the note first.');
			return { type: 'note', text };
		}
		case 'end':
			return { ...ask, text: 'The fight ended.' };
	}
}

function planJoin(f: Fight, who: Joiner[], chance: Chances): StepBody & { text: string } {
	if (!who.length) throw new FightError('Say who joins the fight.');
	const combatants: Combatant[] = [];
	const units: { id: string; name: string }[] = [];
	const said: string[] = [];
	for (const j of who) {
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
				fresh: []
			});
		}
		said.push(j.count > 1 ? `${j.count} × ${name}` : name);
	}
	return { type: 'join', combatants, units, text: `${list(said)} joined the fight.` };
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
	let bennies: string[] = [];
	let pool = 0;
	const wild: string[] = [];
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
			bennies = [...bennies, ...j.bennies];
			pool += j.pool;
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
		bennies,
		pool,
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
	const j = isJoker(drawn) ? jokersWild(f, unit.id) : { pool: 0, bennies: [] };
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
