/**
 * What a player may do in a fight with a character of their own: say how many actions they take,
 * end their turn, attack, reload, change magazines, Soak a hit, make the rolls that are forced on them and
 * spend Bennies otherwise. They ask for one of these by name and the rules work out what it does,
 * so nothing else can be asked for. Whatever is said here goes to the player: it never names
 * anyone as the GM does.
 */
import { z } from 'zod';
import {
	actsOf,
	cannotAct,
	cannotLoad,
	loadOnce,
	loadPatch,
	loadText,
	MOST_ACTIONS,
	usesLeft,
	type Load
} from './actions.ts';
import { cannotAttack } from './act.ts';
import type { Ask } from './fight.ts';
import { AttackAsk, AttackOptions, CALLED, CheckAsk, Target, unsettled } from './matter.ts';
import { diceFor } from './mods.ts';
import { readDamage } from './roll.ts';
import { gearName, loadedIn, magsFor, type Gun, type PlayState } from './state.ts';
import {
	currentUnit,
	fighterOf,
	FightError,
	type Acts,
	type Combatant,
	type Fight
} from './table.ts';
import {
	attackOf,
	hitsOn,
	playerView,
	rollOf,
	type BennyUse,
	type SeenAttack,
	type SeenMine,
	type Watched
} from './watch.ts';

const GunKey = z.string().min(1).max(500);
const Kind = z.string().trim().min(1).max(120).optional();
const Mag = z.number().int().min(0).max(49);
/** What a player may say of an attack. The Drop, a target's speed and the light are the GM's. */
const PlayerOptions = AttackOptions.pick({
	rof: true,
	burst: true,
	doubleTap: true,
	rapidFire: true,
	frenzy: true,
	sweep: true,
	suppress: true,
	slugs: true,
	barrels: true,
	otherHand: true,
	twoWeapons: true,
	unstable: true,
	wild: true,
	scope: true,
	sight: true,
	bipod: true,
	close: true,
	engaged: true,
	gang: true
})
	.extend({ free: z.enum(['no', 'first-strike', 'counterattack']) })
	.partial();
export const PlayerRequest = z.union([
	/** End their turn. */
	z.strictObject({ do: z.literal('end') }),
	/** How many actions they mean to take in their turn. */
	z.strictObject({ do: z.literal('declare'), n: z.number().int().min(1).max(MOST_ACTIONS) }),
	/** Whether they moved in it, or ran. */
	z.strictObject({ do: z.literal('move'), how: z.enum(['no', 'moved', 'ran']) }),
	/** Attack someone they can see. */
	z.strictObject({
		do: z.literal('attack'),
		arm: GunKey,
		at: z
			.array(
				Target.pick({ id: true, dice: true, range: true, cover: true }).extend({
					// What a foe has in hand is not told, so it cannot be aimed at.
					called: z.enum(CALLED).exclude(['weapon']).optional()
				})
			)
			.min(1)
			.max(8),
		options: PlayerOptions.prefault({})
	}),
	/** Roll the damage of their hits; spend a Benny to roll that of one again. */
	z.strictObject({ do: z.literal('damage') }),
	z.strictObject({ do: z.literal('redamage'), hit: z.number().int().min(0).max(199) }),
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
	const view = playerView(w, own);
	const mine = view.mine.find((m) => m.id === id);
	const c = mine && w.fight.combatants.find((x) => x.id === id);
	if (!c) throw new FightError('That is not a character of yours in this fight.');
	if (ask.do === 'soak') return soak(w.fight, c, ask.hit);
	if (ask.do === 'end') return end(w.fight, c, mine);
	if (ask.do === 'roll') return roll(w.fight, c, mine, ask.owed, ask.thing);
	const sees = (to: string) => view.turns.some((t) => t.who.some((o) => o.id === to));
	const found = () => attackOf(w.fight, c, mine.turn, sees);
	if (ask.do === 'attack') return attack(w.fight, c, mine.turn, sees, ask);
	if (ask.do === 'damage') return harm(w.fight, found());
	if (ask.do === 'redamage') return harmAgain(c, found(), ask.hit);
	if (ask.do === 'reroll' && mine.attack) return attackAgain(mine.attack, c);
	if (ask.do === 'reroll' || ask.do === 'settle') return decide(w.fight, c, ask.do);
	if (ask.do === 'move') return move(c, mine.turn, ask.how);
	if (ask.do === 'declare') return declare(c, mine.turn, ask.n);
	if (ask.do === 'act') return other(c, mine.turn, ask.on);
	return ask.do === 'benny' ? spend(c, mine.uses, ask) : load(w.fight, c, mine.turn, ask);
}

/**
 * It is judged by the turn the player sees. Someone hidden may be acting in it, or after it: then
 * their own turn ends all the same, and the other's goes on, since a refusal would tell of them.
 */
function end(f: Fight, c: Combatant, mine: SeenMine): Ask {
	const { turn } = mine;
	if (turn === 'ended') throw new FightError('You have ended your turn already.');
	if (turn === 'shared')
		throw new FightError('Others act on this card too, so the GM ends the turn.');
	if (turn !== 'now') throw new FightError('It is not your turn.');
	if (rollOf(f, c)?.roll.settle) throw new FightError('Settle your roll first.');
	if (c.owes.length) throw new FightError('You have a roll to make first.');
	if (mine.attack?.roll) throw new FightError('Roll your damage first.');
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

function attackAgain(seen: SeenAttack, c: Combatant): Ask {
	if (seen.crit) throw new FightError('A Critical Failure cannot be rolled again.');
	if (!c.state.bennies) throw new FightError('You have no Bennies left.');
	if (!seen.again) throw new FightError('It is too late to roll that again.');
	return { type: 'reroll', roll: 0, against: false, paidBy: c.id };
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
	ask: Extract<z.output<typeof PlayerRequest>, { do: 'reload' | 'swap' | 'fill' }>
): Ask {
	const s = c.state;
	const g = c.profile.gear.guns.find((x) => x.key === ask.gun);
	if (!g) throw new FightError('You have no such gun.');
	const why = cannotAct(s) ?? (ask.do === 'fill' ? undefined : gunTrouble(s, g));
	if (why) throw new FightError(why);
	const kind = () =>
		ask.do === 'swap'
			? ''
			: (ask.kind ?? (ask.do === 'fill' ? magsFor(s, g)[ask.mag] : loadedIn(s, g))?.ammo ?? g.ammo);
	const l: Load =
		ask.do === 'swap'
			? { do: 'swap', mag: ask.mag }
			: ask.do === 'fill'
				? { do: 'fill', mag: ask.mag, kind: kind() }
				: { do: 'reload', kind: kind() };
	const no = cannotLoad(s, g, l);
	if (no) throw new FightError(no);
	// Before the first round there is all the time in the world.
	if (!f.round) {
		const name = gearName(g.name);
		const said = {
			swap: `changed magazines in the ${name}`,
			fill: `filled a magazine for the ${name}`,
			reload: `reloaded the ${name}`
		}[l.do];
		return { type: 'change', id: c.id, patch: loadPatch(s, g, l), said };
	}
	if (g.slow && l.do !== 'swap')
		throw new FightError('Loading a cylinder takes a minute, which is longer than a fight allows.');
	const acts = pay(c, turn);
	// On the run it takes an Agility roll, and may come to nothing (SWADE p. 105).
	if (acts.move === 'ran') {
		clear(f, c);
		return CheckAsk.parse({
			type: 'check',
			who: [c.id],
			as: 'load',
			gear: g.key,
			load: l,
			actions: acts.of,
			counted: true
		});
	}
	const { patch, loading, left } = loadOnce(c, g, l);
	return { type: 'change', id: c.id, patch, said: loadText(g, l, left), acts, loading };
}

/** Nothing else is on the table. It says nothing of what there is, or whose. */
function clear(f: Fight, c: Combatant): void {
	if (rollOf(f, c)) throw new FightError('Settle your roll first.');
	if (unsettled(f.matter)) throw new FightError('Not just yet. Try again in a moment.');
}

type AttackRequest = Extract<z.output<typeof PlayerRequest>, { do: 'attack' }>;

/**
 * An attack on those they can see. How far off it is and what cover it has are the player's word
 * until there are maps; the GM sees them with the roll, and can undo it.
 */
function attack(
	f: Fight,
	c: Combatant,
	turn: SeenMine['turn'],
	sees: (id: string) => boolean,
	ask: AttackRequest
): Ask {
	const why = cannotAct(c.state);
	if (why) throw new FightError(why);
	if (!f.round) throw new FightError('The fight has not begun.');
	const x = fighterOf(f, c);
	const arm = x.arms.find((a) => a.key === ask.arm);
	if (!arm) throw new FightError('You have no such weapon.');
	if (ask.at.some((t) => t.id === c.id || !sees(t.id)))
		throw new FightError('There is nobody like that to attack.');
	if (new Set(ask.at.map((t) => t.id)).size !== ask.at.length)
		throw new FightError('Name each target once.');
	const free = ask.options.free ?? 'no';
	if (free !== 'no' && arm.skill !== 'fighting')
		throw new FightError('That is an attack with a hand weapon.');
	// A free attack comes in somebody else's turn, and costs no action.
	const acts = free === 'no' ? pay(c, turn) : undefined;
	const melee = arm.skill === 'fighting';
	const options = AttackOptions.parse({
		...ask.options,
		rof: melee ? 1 : (ask.options.rof ?? 1),
		aim: !melee && c.posture.includes('aim'),
		...(acts ? { actions: acts.of } : {}),
		...(acts?.move === 'ran' ? { running: true, moved: true } : {}),
		...(acts?.move === 'moved' ? { moved: true } : {})
	});
	const uses: [boolean, string, string][] = [
		[options.frenzy, 'frenzy', 'Frenzy'],
		[options.sweep, 'sweep', 'Sweep'],
		[options.rapidFire, 'rapid-fire', 'Rapid Fire'],
		[free === 'first-strike', 'first-strike', 'First Strike'],
		[free === 'counterattack', 'counterattack', 'Counterattack']
	];
	for (const [on, what, name] of uses)
		if (on && !usesLeft(x, c, what))
			throw new FightError(
				c.used[what] ? `You have used ${name} already.` : `You do not have ${name}.`
			);
	const no = cannotAttack(f, c, arm, options);
	if (no) throw new FightError(no.replace(`${c.name} does not`, 'You do not'));
	if (options.suppress && (arm.skill !== 'shooting' || arm.rof < 2))
		throw new FightError('Suppressive fire takes a Rate of Fire of 2 or more (SWADE p. 107).');
	const template = Boolean(readDamage(arm.damage).template ?? options.suppress);
	const n = diceFor(arm, options);
	const dice = ask.at.reduce((sum, t) => sum + (t.dice ?? 1), 0);
	if (template && ask.at.length > 1)
		throw new FightError('Aim at one. The GM says who else is caught.');
	if (!template && !options.sweep && dice !== n)
		throw new FightError(`Share out all ${n} ${n === 1 ? 'die' : 'dice'} among the targets.`);
	clear(f, c);
	return AttackAsk.parse({
		type: 'attack',
		by: [c.id],
		arm: arm.key,
		at: ask.at,
		options,
		...(acts ? { counted: true } : {})
	});
}

/** The damage of every hit of theirs that they can see and that has none yet. */
function harm(f: Fight, found: ReturnType<typeof attackOf>): Ask {
	const m = f.matter;
	const shots = (found?.at ?? []).filter((i) => {
		const s = m?.kind === 'attack' && m.shots[i];
		return s && s.raises >= 0 && !s.done && !s.evaded && !s.damage;
	});
	if (!shots.length) throw new FightError('You have no hit to roll damage for.');
	return { type: 'damage', shots, behind: false, flip: [], extra: [] };
}

function harmAgain(c: Combatant, found: ReturnType<typeof attackOf>, nth: number): Ask {
	const [shot, seen] = [found?.at[nth], found?.seen.shots[nth]];
	if (shot === undefined || !seen?.damage || seen.done)
		throw new FightError('There is no such damage to roll again.');
	if (!c.state.bennies) throw new FightError('You have no Bennies left.');
	return { type: 'redamage', shot, paidBy: c.id };
}

/** Said after the event it may be more than it was; once a roll was made it cannot be less. */
function move(c: Combatant, turn: SeenMine['turn'], how: 'no' | 'moved' | 'ran'): Ask {
	if (turn === 'ended') throw new FightError('You have ended your turn.');
	if (!turn) throw new FightError('It is not your turn.');
	const { move: was, ...had } = actsOf(c);
	const far = ['no', 'moved', 'ran'];
	if (had.rolled && far.indexOf(how) < far.indexOf(was ?? 'no'))
		throw new FightError('You have made a roll already. Only the GM can change it now.');
	return {
		type: 'actions',
		id: c.id,
		acts: { ...had, ...(how === 'no' ? {} : { move: how }) },
		said: how === 'no' ? 'has not moved this turn' : `${how} this turn`
	};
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
