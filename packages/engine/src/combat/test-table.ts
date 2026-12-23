/** A table for the tests of attacks and rolls: people made to measure, and dice set in advance. */
import type { Trait } from '../dice.ts';
import { DECK, type Card } from './cards.ts';
import type { Arm, Fighter, FightTrait } from './fighter.ts';
import { apply, plan, replay, type Ask, type Chances, type Joiner, type Step } from './fight.ts';
import type { AttackMatter, CheckMatter, RollInput } from './matter.ts';
import { readRollAsk } from './matter.ts';
import type { Gun, PlayProfile, StatePatch } from './state.ts';
import type { Fight } from './table.ts';

const d = (die: Trait['die'], bonus?: number): Trait => (bonus ? { die, bonus } : { die });
export const m4: Arm = {
	key: 'M4|',
	name: 'M4',
	skill: 'shooting',
	die: d(8),
	penalties: [],
	damage: '2d8',
	strength: false,
	ap: 2,
	range: '24/48/96',
	rof: 3,
	burst: true,
	velocity: 'HV',
	gun: 'M4|M4',
	gear: 'M4'
};
export const m4gun: Gun = { key: 'M4|M4', name: 'M4', capacity: 30, ammo: '5.56mm' };
export const pistol: Arm = {
	...m4,
	key: 'Glock|',
	name: 'Glock',
	damage: '2d6',
	ap: 1,
	rof: 1,
	velocity: 'LV',
	gun: 'Glock|Glock',
	gear: 'Glock'
};
export const hatchet: Arm = {
	key: 'Hatchet|',
	name: 'Hatchet',
	skill: 'fighting',
	die: d(8),
	penalties: [],
	damage: 'd6+d6',
	strength: true,
	ap: 0,
	rof: 1,
	gear: 'Hatchet'
};
export const butt: Arm = {
	...hatchet,
	key: 'Rifle butt|',
	name: 'Rifle, the butt',
	gear: 'M4',
	improvised: true
};
export const vest = {
	key: 'worn:Kevlar vest',
	name: 'Kevlar vest',
	armor: 2,
	covers: ['torso' as const],
	ballistic: true
};
export const helmet = {
	key: 'worn:Kevlar helmet',
	name: 'Kevlar helmet',
	armor: 4,
	covers: ['head' as const],
	ballistic: true
};
export const ceramic = {
	key: 'worn:Ceramic inserts',
	name: 'Ceramic inserts',
	armor: 4,
	covers: ['torso' as const],
	ballistic: true,
	breaks: 2
};
export const trait = (id: string, more: Partial<FightTrait> = {}): FightTrait => ({
	id,
	name: id,
	at: ['attack'],
	...more
});

export const sheet = (more: Partial<Fighter> = {}): Fighter => ({
	attributes: { agility: d(8), smarts: d(6), spirit: d(6), strength: d(6), vigor: d(6) },
	skills: {
		shooting: { name: 'Shooting', die: d(8) },
		fighting: { name: 'Fighting', die: d(8) },
		athletics: { name: 'Athletics', die: d(6) },
		healing: { name: 'Healing', die: d(6) },
		intimidation: { name: 'Intimidation', die: d(6) }
	},
	size: 0,
	parry: 6,
	toughness: 5,
	natural: 0,
	worn: [],
	arms: [m4, pistol, hatchet, butt],
	traits: [],
	...more
});
const profile = (name: string, more: Partial<PlayProfile>): PlayProfile => ({
	name,
	kind: 'pc',
	wildCard: true,
	pace: '6',
	parry: '6',
	toughness: '5',
	maxWounds: 3,
	bennies: 3,
	powerPoints: 0,
	extraCards: 0,
	quick: false,
	hesitant: false,
	tactician: 0,
	nerves: 0,
	gear: {
		guns: [m4gun, { key: 'Glock|Glock', name: 'Glock', capacity: 17, ammo: '9mm' }],
		wear: [{ key: 'M4', name: 'M4', start: 2 }],
		spare: {}
	},
	...more
});
export const extra = { kind: 'npc' as const, wildCard: false, maxWounds: 0, bennies: 0 };

export class Table {
	steps: Step[] = [];
	private n = 0;
	/** The faces to come, in order; it is an error to roll more. */
	dice: number[] = [];
	private at = new Map<string, Joiner>();

	constructor(...who: Joiner[]) {
		for (const j of who) this.at.set(j.profile.name, j);
		this.do({ type: 'join', who });
	}
	get fight(): Fight {
		return replay(this.steps);
	}
	do(ask: Ask, deck: Card[] = [...DECK]): Fight {
		const chance: Chances = {
			deck: () => deck,
			id: () => `id${++this.n}`,
			die: (sides) => {
				const face = this.dice.shift();
				if (face === undefined) throw new Error(`Another d${sides} was rolled.`);
				if (face > sides) throw new Error(`${face} on a d${sides}.`);
				return face;
			}
		};
		const before = this.fight;
		const step = JSON.parse(JSON.stringify(plan(before, ask, chance))) as Step;
		apply(before, step);
		this.steps.push(step);
		if (this.dice.length) throw new Error(`Dice left over: ${this.dice.join(', ')}.`);
		return this.fight;
	}
	/** Ask as the page does, with these faces. */
	roll(ask: RollInput, ...dice: number[]): Fight {
		const read = readRollAsk(ask);
		if (!read) throw new Error('That is not an ask.');
		this.dice = dice;
		return this.do(read);
	}
	deal(...top: Card[]): Fight {
		return this.do({ type: 'deal' }, [...top, ...DECK.filter((c) => !top.includes(c))]);
	}
	id(name: string): string {
		return this.fight.combatants.find((c) => c.name === name)!.id;
	}
	who(name: string) {
		return this.fight.combatants.find((c) => c.name === name)!;
	}
	state(name: string) {
		return this.who(name).state;
	}
	change(name: string, patch: StatePatch) {
		return this.do({ type: 'change', id: this.id(name), patch });
	}
	get attack(): AttackMatter {
		return this.fight.matter as AttackMatter;
	}
	get check(): CheckMatter {
		return this.fight.matter as CheckMatter;
	}
	get said(): string {
		return this.steps.at(-1)!.text;
	}
}

export const joins = (
	name: string,
	fighter: Partial<Fighter> = {},
	p: Partial<PlayProfile> = {},
	more: Partial<Joiner> = {}
): Joiner => {
	const who = profile(name, p);
	return {
		characterId: name,
		version: 1,
		profile: who,
		fighter: sheet(fighter),
		side: who.kind === 'pc' ? 'heroes' : 'foes',
		count: 1,
		keep: who.kind === 'pc',
		...more
	};
};
