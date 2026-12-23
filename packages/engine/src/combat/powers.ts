/**
 * How the powers a fight sees most of work (SWADE pp. 153–172). Any other power leaves a
 * condition with its name, for the GM to read.
 */
import { healedTo, type PlayState, type StatePatch } from './state.ts';

export interface PowerRule {
	/** An attack that does this damage; a raise adds a d6. */
	damage?: string;
	/** The Trait that resists it. */
	resist?: string;
	/** Its target rolls against 4, at −2 when it was cast with a raise, rather than against the caster. */
	save?: boolean;
	/** What it does to whoever it takes, in place of a condition. */
	effect?: (s: PlayState, raise: boolean) => { patch: StatePatch; text: string };
}

const wounds = (n: number) => `${n} ${n === 1 ? 'Wound' : 'Wounds'}`;

export const POWERS: Record<string, PowerRule> = {
	bolt: { damage: '2d6' },
	blast: { damage: '2d6 MBT' },
	burst: { damage: '2d6 Cone' },
	healing: {
		effect: (s, raise) => {
			const n = Math.min(s.wounds, raise ? 2 : 1);
			return {
				// An Extra comes back to the fight, Shaken (p. 162).
				patch: {
					...healedTo(s, s.wounds - n),
					bleedingOut: false,
					incapacitated: false,
					...(s.incapacitated && !s.wounds ? { shaken: true } : {})
				},
				text: n ? `loses ${wounds(n)}` : s.incapacitated ? 'is back in the fight' : 'is unhurt'
			};
		}
	},
	relief: {
		effect: (s, raise) => {
			const n = Math.min(s.fatigue, raise ? 2 : 1);
			return {
				patch: { fatigue: s.fatigue - n, shaken: false, ...(raise ? { stunned: false } : {}) },
				text: `loses ${n} Fatigue, and is not Shaken${raise ? ' or Stunned' : ''}`
			};
		}
	},
	stun: {
		resist: 'vigor',
		save: true,
		effect: () => ({ patch: { stunned: true }, text: 'is Stunned and falls Prone' })
	},
	confusion: {
		resist: 'smarts',
		save: true,
		effect: () => ({
			patch: { distracted: true, vulnerable: true },
			text: 'is Distracted and Vulnerable'
		})
	},
	entangle: {
		effect: (_, raise) => ({
			patch: raise ? { bound: true, entangled: false } : { entangled: true },
			text: raise ? 'is Bound' : 'is Entangled'
		})
	},
	havoc: {
		effect: () => ({ patch: { distracted: true }, text: 'is Distracted, and rolls Strength' })
	},
	slumber: { resist: 'spirit', save: true },
	transform: { resist: 'spirit', save: true },
	banish: { resist: 'spirit' },
	beguile: { resist: 'spirit' },
	'bind-entity': { resist: 'spirit' },
	curse: { resist: 'spirit' },
	'drain-power-points': { resist: 'spirit' },
	empathy: { resist: 'spirit' },
	'mind-reading': { resist: 'smarts' },
	'mind-wipe': { resist: 'smarts' },
	puppet: { resist: 'spirit' }
};
