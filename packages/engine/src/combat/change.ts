/** How a combatant is changed, by hand or by a roll: one way, so its turn is kept right. */
import { changeState, type PlayState, type StatePatch } from './state.ts';
import {
	combatantOf,
	upIn,
	type Acts,
	type Boost,
	type Fight,
	type Loading,
	type Owed,
	type Posture,
	type Unit
} from './table.ts';

/** What happens to one combatant. Everything in it is how it stands afterwards. */
export interface Change {
	id: string;
	patch?: StatePatch;
	used?: Record<string, number>;
	posture?: Posture[];
	boosts?: Boost[];
	owes?: Owed[];
	gained?: Record<string, number>;
	acts?: Acts;
	loading?: Loading;
}

export const setUnit = (f: Fight, id: string, to: Partial<Unit>): Fight => ({
	...f,
	units: f.units.map((u) => (u.id === id ? { ...u, ...to } : u))
});

/** `again`: a roll that makes it Distracted once more keeps it so a turn longer. */
export function change(f: Fight, { id, patch, ...rest }: Change, again = false): Fight {
	const c = combatantOf(f, id);
	const state = patch ? changeState(c.state, patch, c.profile) : c.state;
	const mine = f.turns.includes(c.unit);
	// Distracted or Vulnerable since its own turn began, it stays so through the next (p. 100).
	const fresh = (['distracted', 'vulnerable'] as const).filter(
		(k) =>
			state[k] && (c.fresh.includes(k) || (mine && (!c.state[k] || (again && patch?.[k] === true))))
	);
	const next = {
		...f,
		combatants: f.combatants.map((x) => (x.id === id ? { ...x, ...rest, state, fresh } : x))
	};
	return patch ? loseHold(next, c.unit) : next;
}

/** Shaken or Stunned on Hold: the Hold and the turn are lost (SWADE p. 102). */
function loseHold(f: Fight, unit: string): Fight {
	const u = f.units.find((x) => x.id === unit);
	const ready = (s: PlayState) => !s.shaken && !s.stunned && !s.incapacitated;
	if (!u?.hold || upIn(f, unit).some((c) => ready(c.state))) return f;
	return setUnit(f, unit, { hold: false, done: true, card: null });
}
