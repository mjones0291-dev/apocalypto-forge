/** What players see of one combatant: an allow-list, like the rest of what they are sent. */
import { FLAG_NAMES, type Flag } from './state.ts';
import type { Combatant, Side } from './table.ts';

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

/** A name the GM gave it for the fight is the GM's, so a player character goes by its own. */
export const nameOf = (c: Combatant) =>
	c.alias ?? (c.profile.kind === 'pc' ? c.profile.name : 'Someone');

export function seen(c: Combatant, mine: boolean): SeenCombatant {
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
