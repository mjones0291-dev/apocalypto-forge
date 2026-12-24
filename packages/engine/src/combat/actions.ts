/**
 * Actions in a turn (SWADE p. 103): how many somebody means to take, how many are used, and what
 * reloading takes of them (p. 105). They bind players; the GM is only told when there are too many.
 */
import type { AttackOptions, CheckAsk, Purpose } from './matter.ts';
import type { z } from 'zod';
import { has, type Fighter } from './fighter.ts';
import { fillMag, loadedIn, magsFor, reload, swapMag } from './state.ts';
import type { Gun, GunState, PlayState, StatePatch } from './state.ts';
import type { Acts, Combatant, Fight, Loading } from './table.ts';

/** The most anyone can take in a turn. */
export const MOST_ACTIONS = 3;

/** One action, until more are declared. */
export const actsOf = (c: Combatant): Acts => c.acts ?? { of: 1, spent: 0 };

/** Only what is done in one's own turn is counted. */
export const isCounted = (f: Fight, c: Combatant): boolean =>
	f.round > 0 && f.turns.includes(c.unit);

const ACTIONS: Purpose[] = [
	'test',
	'support',
	'grapple',
	'crush',
	'push',
	'free',
	'heal',
	'unjam',
	'patch'
];
/** Recovering and resisting are free. A plain Trait roll may be either, so the GM says. */
export const checkCost = (ask: Pick<z.output<typeof CheckAsk>, 'as' | 'act'>): number =>
	(ask.act ?? ACTIONS.includes(ask.as)) ? 1 : 0;

/** Drawing the weapon fast is an action as well (Section 7), but for Quick Draw. */
export const attackCost = (x: Fighter, o: Pick<AttackOptions, 'free' | 'draw'>): number =>
	o.free !== 'no' ? 0 : o.draw && !has(x, 'quick-draw') ? 2 : 1;

/** Why somebody has nothing but free actions, in words for their player. */
export const cannotAct = (s: PlayState): string | undefined =>
	s.dead || s.incapacitated
		? 'You are out of action.'
		: s.stunned
			? 'You are Stunned, and cannot act.'
			: s.shaken
				? 'You are Shaken, and have only free actions.'
				: undefined;

// ---- reloading --------------------------------------------------------------------

export type Load =
	| { do: 'reload'; kind: string }
	| { do: 'swap'; mag: number }
	| { do: 'fill'; mag: number; kind: string };

const loadKey = (l: Load) => [l.do, 'mag' in l ? l.mag : '', 'kind' in l ? l.kind : ''].join(':');

/** Actions from the start: for a magazine or a belt, or for one loose round. */
function loadCost(g: Gun, l: Load): number {
	// Rounds into a magazine are pressed in one by one, whatever gun it is for.
	if (l.do === 'fill' || (l.do === 'reload' && g.mag)) return 1;
	return (g.load ?? 1) + (g.foreign ? 1 : 0);
}
/** Actions still to go before it is loaded so. */
export const loadLeft = (loading: Loading | undefined, g: Gun, l: Load): number => {
	const had = loading?.[g.key];
	return loadCost(g, l) - (had?.what === loadKey(l) ? had.n : 0);
};

/** What is loaded once the work is done; `most` is how many loose rounds go in. */
export const loadPatch = (s: PlayState, g: Gun, l: Load, most?: number): StatePatch =>
	l.do === 'swap'
		? swapMag(s, g, l.mag)
		: l.do === 'fill'
			? fillMag(s, g, l.mag, l.kind, most)
			: reload(s, g, l.kind, most);

/** One action of it. Progress is kept from turn to turn. */
export function loadOnce(
	c: Combatant,
	g: Gun,
	l: Load
): { patch: StatePatch; loading: Loading; left: number } {
	const cost = loadCost(g, l);
	const left = loadLeft(c.loading, g, l) - 1;
	const loading = { ...c.loading };
	delete loading[g.key];
	const what = loadKey(l);
	if (left > 0)
		return { patch: {}, loading: { ...loading, [g.key]: { what, n: cost - left } }, left };
	// Outside one's loading system it is one more for the whole reload, and not for every round.
	const more = l.do === 'reload' && !g.mag && g.foreign && g.capacity > 1;
	return {
		patch: loadPatch(c.state, g, l, 1),
		loading: more ? { ...loading, [g.key]: { what, n: cost - 1 } } : loading,
		left: 0
	};
}

/** What it takes to do all of it at once, as the GM may. */
export function loadAll(s: PlayState, g: Gun, l: Load): number {
	if (l.do === 'swap') return loadCost(g, l);
	const patch = loadPatch(s, g, l);
	const had = l.do === 'fill' ? magsFor(s, g)[l.mag] : loadedIn(s, g);
	const now: GunState | null | undefined =
		l.do === 'fill' ? patch.mags?.[g.key]?.[l.mag] : patch.guns?.[g.key];
	if (!had || !now) return 0;
	const rounds = now.loaded - ((had.ammo ?? g.ammo) === l.kind ? had.loaded : 0);
	if (rounds < 1) return 0;
	return l.do === 'fill' || g.mag ? rounds : rounds * (g.load ?? 1) + (g.foreign ? 1 : 0);
}
