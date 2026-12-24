/**
 * What a player may do in a fight with a character of their own: say how many actions they take,
 * end their turn, reload, change magazines, Soak a hit, make the rolls that are forced on them and
 * spend Bennies otherwise. They ask for one of these by name and the rules work out what it does,
 * so nothing else can be asked for. Whatever is said here goes to the player: it never names
 * anyone as the GM does.
 */
import { z } from 'zod';
import { actsOf, cannotAct, loadOnce, loadPatch, MOST_ACTIONS, type Load } from './actions.ts';
import type { Ask } from './fight.ts';
import { CheckAsk, unsettled } from './matter.ts';
import {
	gearName,
	kindsFor,
	loadedIn,
	magsFor,
	type Gun,
	type GunState,
	type PlayState
} from './state.ts';
import { currentUnit, FightError, type Acts, type Combatant, type Fight } from './table.ts';
import { hitsOn, playerView, rollOf, type BennyUse, type SeenMine, type Watched } from './watch.ts';

const GunKey = z.string().min(1).max(500);
const Kind = z.string().trim().min(1).max(120).optional();
const Mag = z.number().int().min(0).max(49);
export const PlayerRequest = z.union([
	/** End their turn. */
	z.strictObject({ do: z.literal('end') }),
	/** How many actions they mean to take in their turn. */
	z.strictObject({ do: z.literal('declare'), n: z.number().int().min(1).max(MOST_ACTIONS) }),
	/** Use one on a weapon drawn fast, or on what is done only at the table. */
	z.strictObject({ do: z.literal('act'), on: z.enum(['draw', 'other']) }),
	/** Spend a Benny to Soak (SWADE p. 96): which of the hits they are shown. */
	z.strictObject({ do: z.literal('soak'), hit: z.number().int().min(0).max(199) }),
	/** Make a roll they owe; for a hit in the hand, with what was in it. */
	z.strictObject({
		do: z.literal('roll'),
		owed: z.number().int().min(0).max(99),
		thing: GunKey.optional()
	}),
	/** Spend a Benny to make the roll on the table again, or let it stand. */
	z.strictObject({ do: z.literal('reroll') }),
	z.strictObject({ do: z.literal('settle') }),
	/** One action of loading loose rounds into the gun. */
	z.strictObject({ do: z.literal('reload'), gun: GunKey, kind: Kind }),
	/** One action of putting another magazine in it. */
	z.strictObject({ do: z.literal('swap'), gun: GunKey, mag: Mag }),
	/** Press a loose round into a magazine. */
	z.strictObject({ do: z.literal('fill'), gun: GunKey, mag: Mag, kind: Kind }),
	/** Spend a Benny (SWADE p. 90). */
	z.strictObject({ do: z.literal('benny'), on: z.enum(['shaken', 'power', 'card']) }),
	z.strictObject({
		do: z.literal('benny'),
		on: z.literal('story'),
		why: z.string().trim().min(1).max(200)
	})
]);
export type PlayerRequest = z.input<typeof PlayerRequest>;

/** Changing one of these for the other would do nothing. */
export const sameLoad = (a: GunState, b: GunState) => a.loaded === b.loaded && a.ammo === b.ammo;

/** What keeps this gun from being loaded, whoever would do it. */
export const gunTrouble = (s: PlayState, g: Gun): string | undefined => {
	const fault = s.faults[g.key] ?? s.faults[g.key.split('|')[0]!];
	return fault === 'dropped' || fault === 'broken' ? `${g.name} is ${fault}.` : undefined;
};

const NOT_NOW: Record<BennyUse, string> = {
	shaken: 'You are not Shaken.',
	power: 'You have all your Power Points.',
	card: 'A new card is bought before anyone acts (SWADE p. 90). Ask the GM.',
	story: 'You cannot spend a Benny now.'
};

/** The step a player asks for with one of their own, or a refusal in words meant for them. */
export function playerAsk(
	w: Watched,
	own: ReadonlySet<string>,
	id: string,
	ask: z.output<typeof PlayerRequest>
): Ask {
	const mine = playerView(w, own).mine.find((m) => m.id === id);
	const c = mine && w.fight.combatants.find((x) => x.id === id);
	if (!c) throw new FightError('That is not a character of yours in this fight.');
	if (ask.do === 'soak') return soak(w.fight, c, ask.hit);
	if (ask.do === 'end') return end(w.fight, c, mine.turn);
	if (ask.do === 'roll') return roll(w.fight, c, mine, ask.owed, ask.thing);
	if (ask.do === 'reroll' || ask.do === 'settle') return decide(w.fight, c, ask.do);
	if (ask.do === 'declare') return declare(c, mine.turn, ask.n);
	if (ask.do === 'act') return other(c, mine.turn, ask.on);
	return ask.do === 'benny' ? spend(c, mine.uses, ask) : load(w.fight, c, mine.turn, ask);
}

/**
 * It is judged by the turn the player sees. Someone hidden may be acting in it, or after it: then
 * their own turn ends all the same, and the other's goes on, since a refusal would tell of them.
 */
function end(f: Fight, c: Combatant, turn: SeenMine['turn']): Ask {
	if (turn === 'ended') throw new FightError('You have ended your turn already.');
	if (turn === 'shared')
		throw new FightError('Others act on this card too, so the GM ends the turn.');
	if (turn !== 'now') throw new FightError('It is not your turn.');
	if (rollOf(f, c)?.roll.settle) throw new FightError('Settle your roll first.');
	if (c.owes.length) throw new FightError('You have a roll to make first.');
	if (currentUnit(f)?.id === c.unit && unsettled(f.matter))
		throw new FightError('The GM is still working something out. Try again in a moment.');
	return { type: 'next', unit: c.unit, by: c.id };
}

function soak(f: Fight, c: Combatant, nth: number): Ask {
	const found = hitsOn(f, c)[nth];
	if (!found) throw new FightError('There is no such hit to Soak.');
	if (!c.state.bennies) throw new FightError('You have no Bennies left.');
	if (!found.hit.open) throw new FightError('That one cannot be Soaked any further.');
	return { type: 'soak', shot: found.shot, paidBy: c.id, pp: 0, flip: [], extra: [] };
}

function roll(f: Fight, c: Combatant, mine: SeenMine, nth: number, thing?: string): Ask {
	const owed = c.owes[nth];
	const { things } = mine.owed[nth] ?? {};
	if (!owed || !mine.owed[nth]) throw new FightError('You have no such roll to make.');
	if (rollOf(f, c)) throw new FightError('Settle your roll first.');
	// It says nothing of what else is on the table, or whose it is.
	if (unsettled(f.matter)) throw new FightError('Not just yet. Try again in a moment.');
	if (things && !things.some((x) => x.key === thing))
		throw new FightError('Say what was in your hand.');
	return CheckAsk.parse({
		type: 'check',
		who: [c.id],
		as: owed.roll,
		owed: nth,
		...(things ? { gear: thing } : {})
	});
}

function decide(f: Fight, c: Combatant, what: 'reroll' | 'settle'): Ask {
	const found = rollOf(f, c);
	if (!found) throw new FightError('You have no roll to decide on.');
	if (what === 'settle') {
		if (!found.roll.settle) throw new FightError('The GM takes it from here.');
		return { type: 'accept' };
	}
	if (found.roll.crit) throw new FightError('A Critical Failure cannot be rolled again.');
	if (!found.roll.again) throw new FightError('You have no Bennies left.');
	return { type: 'reroll', roll: found.at, against: false, paidBy: c.id };
}

function spend(
	c: Combatant,
	uses: readonly BennyUse[],
	ask: Extract<z.output<typeof PlayerRequest>, { do: 'benny' }>
): Ask {
	if (!c.state.bennies) throw new FightError('You have no Bennies left.');
	if (!uses.includes(ask.on)) throw new FightError(NOT_NOW[ask.on]);
	const bennies = c.state.bennies - 1;
	switch (ask.on) {
		case 'shaken':
			return { type: 'unshake', id: c.id, paidBy: c.id };
		case 'card':
			return { type: 'card', unit: c.unit, paidBy: c.id };
		case 'power': {
			const powerPoints = Math.min(c.profile.powerPoints, c.state.powerPoints + 5);
			return {
				type: 'change',
				id: c.id,
				patch: { bennies, powerPoints },
				said: 'spent a Benny on Power Points'
			};
		}
		case 'story':
			return { type: 'change', id: c.id, patch: { bennies }, said: `spent a Benny (“${ask.why}”)` };
	}
}

function load(
	f: Fight,
	c: Combatant,
	turn: SeenMine['turn'],
	ask: Exclude<
		z.output<typeof PlayerRequest>,
		{ do: 'benny' | 'end' | 'soak' | 'roll' | 'reroll' | 'settle' | 'declare' | 'act' }
	>
): Ask {
	const s = c.state;
	const g = c.profile.gear.guns.find((x) => x.key === ask.gun);
	if (!g) throw new FightError('You have no such gun.');
	const why = cannotAct(s) ?? (ask.do === 'fill' ? undefined : gunTrouble(s, g));
	if (why) throw new FightError(why);
	const name = gearName(g.name);
	let l: Load;
	if (ask.do === 'swap') {
		const next = magsFor(s, g)[ask.mag];
		if (!next) throw new FightError('There is no such magazine.');
		if (sameLoad(next, loadedIn(s, g)))
			throw new FightError('That magazine has just what is in the gun.');
		l = { do: 'swap', mag: ask.mag };
	} else {
		const have = ask.do === 'fill' ? magsFor(s, g)[ask.mag] : loadedIn(s, g);
		if (!have) throw new FightError('There is no such magazine.');
		const kind = ask.kind ?? have.ammo ?? g.ammo;
		if (!kindsFor(s, g).includes(kind)) throw new FightError('It does not take those.');
		if (have.loaded >= g.capacity && kind === (have.ammo ?? g.ammo))
			throw new FightError('It is full.');
		if (s.ammo[kind] === 0) throw new FightError(`You have no loose ${kind} left.`);
		l = ask.do === 'fill' ? { do: 'fill', mag: ask.mag, kind } : { do: 'reload', kind };
	}
	const words = {
		swap: `changed magazines in the ${name}`,
		fill: `filled a magazine for the ${name}`,
		reload: `reloaded the ${name}`
	};
	// Before the first round there is all the time in the world.
	if (!f.round) return { type: 'change', id: c.id, patch: loadPatch(s, g, l), said: words[l.do] };
	if (g.slow && l.do !== 'swap')
		throw new FightError('Loading a cylinder takes a minute, which is longer than a fight allows.');
	const acts = pay(c, turn);
	const { patch, loading, left } = loadOnce(c, g, l);
	const round = l.do === 'reload' ? `loaded a round into the ${name}` : words[l.do];
	const said = left
		? `is loading the ${name}, ${left} more ${left === 1 ? 'action' : 'actions'} to go`
		: l.do === 'fill'
			? `put a round in a magazine for the ${name}`
			: round;
	return { type: 'change', id: c.id, patch, said, acts, loading };
}

/** One action of those declared, or a refusal. It goes by the turn the player sees. */
function pay(c: Combatant, turn: SeenMine['turn']): Acts {
	if (turn === 'ended') throw new FightError('You have ended your turn.');
	if (!turn) throw new FightError('It is not your turn.');
	const had = actsOf(c);
	if (had.spent >= had.of)
		throw new FightError(
			had.rolled || had.of >= MOST_ACTIONS
				? 'You have used all your actions. Only the GM can allow another.'
				: 'You have used all your actions. Choose to take more, or end your turn.'
		);
	return { ...had, spent: had.spent + 1 };
}

/** They may change their mind until a roll is made: its penalty depends on it. */
function declare(c: Combatant, turn: SeenMine['turn'], n: number): Ask {
	const why = cannotAct(c.state);
	if (why) throw new FightError(why);
	if (turn === 'ended') throw new FightError('You have ended your turn.');
	if (!turn) throw new FightError('It is not your turn.');
	const had = actsOf(c);
	if (had.rolled)
		throw new FightError('You have made a roll already. Only the GM can change it now.');
	if (n < had.spent) throw new FightError(`You have used ${had.spent} already.`);
	return { type: 'actions', id: c.id, acts: { ...had, of: n } };
}

function other(c: Combatant, turn: SeenMine['turn'], on: 'draw' | 'other'): Ask {
	const why = cannotAct(c.state);
	if (why) throw new FightError(why);
	const said = on === 'draw' ? 'drew a weapon fast' : 'used an action on something else';
	return { type: 'actions', id: c.id, acts: pay(c, turn), said };
}
