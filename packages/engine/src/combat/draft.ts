/** What every roll in a fight is worked out on: the fight as it changes, and what was said. */
import { formatTrait } from '../dice.ts';
import { actsOf, isCounted } from './actions.ts';
import { change, type Change } from './change.ts';
import type { Fighter } from './fighter.ts';
import type { Matter, Purpose, Rolled } from './matter.ts';
import { traitDie, traitName } from './mods.ts';
import {
	raisesOver,
	rollTrait,
	type Plus,
	type Roller,
	type TraitRoll,
	type TypedRoll
} from './roll.ts';
import type { StatePatch } from './state.ts';
import { combatantOf, fighterOf, FightError, type Combatant, type Fight } from './table.ts';

export interface ActStep {
	type: 'act';
	/** The attack or roll as it stands now; null when it is over. */
	matter: Matter | null;
	changes: Change[];
	/** The GM's Bennies, when one was spent. */
	pool?: number;
	/** An attack or a roll began with it, and does not go on from the one before. */
	begins?: true;
	/** A Finishing Move, which leaves nothing on the table. */
	finished?: { by: string; to: string };
}

/** The fight as the ask changes it, with what it did on the way. */
export class Draft {
	changes: Change[] = [];
	said: string[] = [];
	readonly was: number;
	f: Fight;
	constructor(
		f: Fight,
		readonly roll: Roller
	) {
		this.f = f;
		this.was = f.pool;
	}
	get(id: string): Combatant {
		return combatantOf(this.f, id);
	}
	sheet(id: string): Fighter {
		return fighterOf(this.f, this.get(id));
	}
	set(c: Change) {
		this.changes.push(c);
		this.f = change(this.f, c, true);
	}
	patch(id: string, patch: StatePatch) {
		if (Object.keys(patch).length) this.set({ id, patch });
	}
	say(...text: string[]) {
		this.said.push(...text.filter(Boolean));
	}
	use(id: string, what: string) {
		const used = this.get(id).used;
		this.set({ id, used: { ...used, [what]: (used[what] ?? 0) + 1 } });
	}
	/** Use up actions, of so many meant. What is done out of turn is not counted. */
	act(id: string, n: number, of?: number, counted?: boolean) {
		const c = this.get(id);
		if (!n || !(counted || isCounted(this.f, c))) return;
		const had = actsOf(c);
		this.set({
			id,
			acts: {
				...had,
				of: of ?? had.of,
				spent: had.spent + n,
				...(of !== undefined ? { rolled: true } : {})
			}
		});
	}
	/** It has made this turn's roll to recover from something. */
	tried(id: string, as: Purpose, counted?: boolean) {
		const c = this.get(id);
		if (!(counted || isCounted(this.f, c))) return;
		const had = actsOf(c);
		if (!had.tried?.includes(as))
			this.set({ id, acts: { ...had, tried: [...(had.tried ?? []), as] } });
	}
	/** Take a Benny from whoever pays; 'free' is a reroll that an Edge or the GM gives. */
	pay(payer: string, forWhom: string): string {
		if (payer === 'free') return 'a free reroll';
		if (payer === 'pool') {
			if (this.get(forWhom).profile.kind === 'pc')
				throw new FightError("The GM's Bennies are not for the players' characters.");
			if (!this.f.pool) throw new FightError('The GM has no Bennies left.');
			this.f = { ...this.f, pool: this.f.pool - 1 };
			return "one of the GM's Bennies";
		}
		const c = this.get(payer);
		if (!c.state.bennies) throw new FightError(`${c.name} has no Bennies left.`);
		this.patch(c.id, { bennies: c.state.bennies - 1 });
		return payer === forWhom ? 'a Benny' : `${c.name}'s Benny`;
	}
	/** Support is spent on the roll it helps. */
	spendBoosts(id: string, trait: string) {
		const c = this.get(id);
		const left = c.boosts.filter((b) => b.trait && b.trait !== trait);
		if (left.length !== c.boosts.length) this.set({ id, boosts: left });
	}
	step(matter: Matter | null): ActStep & { text: string } {
		return {
			type: 'act',
			matter,
			changes: this.changes,
			...(this.f.pool === this.was ? {} : { pool: this.f.pool }),
			text: this.said.join(' ')
		};
	}
}

export const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** "8+3, wild 5": the faces of a roll. */
export const rollText = (r: TraitRoll) =>
	`${r.dice.map((d) => d.join('+')).join(', ')} on ${formatTrait(r.die)}${r.wild ? `, ${r.wild.join('+')} on the Wild Die` : ''}`;
export const raiseText = (raises: number) =>
	raises < 1 ? '' : raises === 1 ? ' with a raise' : ` with ${raises} raises`;

/** Whoever cannot act at all. Being Shaken or Stunned is the GM's to weigh. */
export function ableToAct(c: Combatant) {
	if (c.state.dead || c.state.incapacitated)
		throw new FightError(`${c.name} is ${c.state.dead ? 'dead' : 'Incapacitated'}.`);
}

export function makeRoll(
	d: Draft,
	who: string[],
	trait: string,
	mods: Plus[],
	group: boolean,
	typed?: TypedRoll
): Rolled {
	const c = d.get(who[0]!);
	const x = d.sheet(c.id);
	const { die } = traitDie(x, c.state, trait);
	const roll = rollTrait(die, 1, c.profile.wildCard || group ? 6 : 0, d.roll, typed);
	for (const id of who) d.spendBoosts(id, trait);
	return {
		who,
		trait,
		name: traitName(x, trait),
		roll,
		mods,
		tn: 4,
		total: 0,
		raises: -1,
		tries: 1
	};
}

/** An opposed roll has to beat both 4 and the other's total (SWADE p. 88). */
export function contest(r: Rolled, foe?: Rolled): number {
	if (r.roll.crit) return -1;
	const against = foe && !foe.roll.crit ? foe.total : -Infinity;
	if (r.total < r.tn || r.total <= against) return -1;
	return raisesOver(r.total, Math.max(r.tn, against));
}
