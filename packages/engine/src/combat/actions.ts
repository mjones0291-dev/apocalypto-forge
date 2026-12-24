/**
 * Actions in a turn (SWADE p. 103): how many somebody means to take, how many are used, and what
 * reloading takes of them (p. 105). They bind players; the GM is only told when there are too many.
 */
import type { AttackOptions, CheckAsk, LoadAsk, Purpose } from './matter.ts';
import type { z } from 'zod';
import { has, type AutoTrait, type Fighter } from './fighter.ts';
import { fillMag, gearName, kindsFor, loadedIn, magsFor, reload, swapMag } from './state.ts';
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
	'load',
	'patch'
];
/** Recovering and resisting are free. A plain Trait roll may be either, so the GM says. */
export const checkCost = (ask: Pick<z.output<typeof CheckAsk>, 'as' | 'act'>): number =>
	(ask.act ?? ACTIONS.includes(ask.as)) ? 1 : 0;

/** Rolled as a free action when a turn starts, and once in it (SWADE pp. 95, 100, 106, 176). */
export const RECOVERS: Purpose[] = ['bleeding', 'unstun', 'unshake', 'regenerate'];
/** Something it could try to be rid of, or to put right. */
export interface Try {
	as: Purpose;
	/** The jammed gun, or the worn thing. */
	gear?: string;
	free: boolean;
}
export function triesOf(x: Fighter, c: Combatant): Try[] {
	const s = c.state;
	if (s.dead) return [];
	const heals = x.traits.some((t) => t.id.startsWith('regeneration-fast'));
	const recover: [Purpose, boolean][] = [
		['bleeding', s.bleedingOut],
		['unstun', s.stunned && !s.incapacitated],
		['unshake', s.shaken && !s.incapacitated],
		['regenerate', heals && (s.wounds > 0 || s.incapacitated)]
	];
	const out: Try[] = recover.flatMap(([as, on]) =>
		on && !c.acts?.tried?.includes(as) ? [{ as, free: true }] : []
	);
	if (cannotAct(s)) return out;
	if (s.bound || s.entangled) out.push({ as: 'free', free: false });
	for (const [gear, fault] of Object.entries(s.faults))
		if (fault === 'jammed') out.push({ as: 'unjam', gear, free: false });
	for (const [gear, n] of Object.entries(c.gained))
		if (n) out.push({ as: 'patch', gear, free: false });
	return out;
}

/** Attacks an Edge gives so many times: in a turn, or out of it (SWADE pp. 41–45). */
export const EDGE_USES: [string, [AutoTrait, number][]][] = [
	[
		'frenzy',
		[
			['improved-frenzy', 2],
			['frenzy', 1]
		]
	],
	[
		'sweep',
		[
			['improved-sweep', 1],
			['sweep', 1]
		]
	],
	[
		'rapid-fire',
		[
			['improved-rapid-fire', 2],
			['rapid-fire', 1]
		]
	],
	[
		'first-strike',
		[
			['improved-first-strike', 3],
			['first-strike', 1]
		]
	],
	[
		'counterattack',
		[
			['improved-counterattack', 3],
			['counterattack', 1]
		]
	]
];
/** How many more times it can, this round; none without the Edge. */
export function usesLeft(x: Fighter, c: Combatant, what: string): number {
	const best = EDGE_USES.find(([k]) => k === what)?.[1].find(([id]) => has(x, id));
	return best ? Math.max(0, best[1] - (c.used[what] ?? 0)) : 0;
}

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

/** Changing one of these for the other would do nothing. */
export const sameLoad = (a: GunState, b: GunState) => a.loaded === b.loaded && a.ammo === b.ammo;

// ---- reloading --------------------------------------------------------------------

export type Load = LoadAsk;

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

/** Why it cannot be loaded so, or nothing. */
export function cannotLoad(s: PlayState, g: Gun, l: Load): string | undefined {
	const have = l.do === 'reload' ? loadedIn(s, g) : magsFor(s, g)[l.mag];
	if (!have) return 'There is no such magazine.';
	if (l.do === 'swap')
		return sameLoad(have, loadedIn(s, g))
			? 'That magazine has just what is in the gun.'
			: undefined;
	if (!kindsFor(s, g).includes(l.kind)) return 'It does not take those.';
	if (have.loaded >= g.capacity && l.kind === (have.ammo ?? g.ammo)) return 'It is full.';
	return s.ammo[l.kind] === 0 ? `You have no loose ${l.kind} left.` : undefined;
}

/** What one action of loading did, after a name: "changed magazines in the M4". */
export const loadText = (g: Gun, l: Load, left: number): string => {
	const name = gearName(g.name);
	if (left)
		return `is loading the ${name}, ${left} more ${left === 1 ? 'action' : 'actions'} to go`;
	return l.do === 'swap'
		? `changed magazines in the ${name}`
		: l.do === 'fill'
			? `put a round in a magazine for the ${name}`
			: `loaded a round into the ${name}`;
};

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
