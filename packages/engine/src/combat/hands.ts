/** What somebody has in hand: how hard it is to hit, what breaks it, and the roll to keep hold. */
import type { Arm, Fighter } from './fighter.ts';
import type { Purpose, Shot } from './matter.ts';
import { gearName } from './state.ts';
import type { Combatant, Owed } from './table.ts';

/** The weapons it could be made to drop: one for each thing, whatever ways there are to use it. */
export function held(x: Fighter, c: Combatant): Arm[] {
	const out: Arm[] = [];
	for (const arm of x.arms) {
		if (!arm.gear || arm.improvised || out.some((a) => a.gear === arm.gear)) continue;
		const fault = c.state.faults[arm.gear];
		if (fault !== 'dropped' && fault !== 'broken') out.push(arm);
	}
	return out;
}

const SMALL =
	/knife|dagger|bayonet|hatchet|pistol|revolver|derringer|baton|grenade|glock|knuckle|\bstake\b/;
/** A thing the size of a pistol is −4 to hit; a sword three feet long is −2 (SWADE p. 99). */
export const itemScale = (arm: Arm): number =>
	/handgun|pistol/.test(arm.spec ?? '') || SMALL.test(arm.name.toLowerCase()) ? -4 : -2;

/** How much a hand weapon takes before it breaks (Section 7). */
export function weaponToughness(arm: Arm): number {
	const name = arm.name.toLowerCase();
	if (arm.improvised) return 10;
	const bladed = /knife|sword|saber|sabre|machete|bayonet|dagger|rapier|cutlass|katana/.test(name);
	// Plain silver is half as strong as steel; a relic or hardened silver is not.
	if (bladed) return arm.silver && /^silver\b/.test(arm.notes ?? '') ? 5 : 10;
	if (/axe|hatchet|club|hammer|crowbar|mace|maul|baton/.test(name)) return 8;
	if (/spear|staff|bow|haft|pike|lance|pole/.test(name)) return 6;
	return 10;
}
/** Shot or struck at: a firearm is Hardness 9 (SWADE p. 98), and the rest is as in Section 7. */
export const itemToughness = (arm: Arm): number =>
	arm.skill === 'shooting' && !/bow/.test(arm.name.toLowerCase()) ? 9 : weaponToughness(arm);

/** Whether the damage breaks it: it equals or exceeds its Hardness (SWADE p. 98). */
export const breaks = (s: Shot): boolean =>
	Boolean(s.item && s.damage && s.damage.total >= s.damage.toughness);

/** Rolls made only when they are owed, one at a time. */
const OWED: readonly Purpose[] = ['footing', 'grip', 'fumble', 'stumble'];
export const isOwed = (as: Purpose): boolean => OWED.includes(as);

/** The roll it owes for this, and where it stands among them; −1 when it owes none. */
export function owedAt(c: Combatant, as: Purpose, nth?: number): number {
	if (nth !== undefined && c.owes[nth]?.roll === as) return nth;
	return c.owes.findIndex((o) => o.roll === as);
}
/** What an owed roll is for, as the page and the log tell it. */
export function owedText(o: Owed): string {
	switch (o.roll) {
		case 'incapacitated':
			return `Vigor, for being brought down${o.injury ? ` (${o.injury})` : ''}`;
		case 'footing':
			return 'Athletics, to stay on its feet';
		case 'fumble':
			return `Agility, to keep hold of ${gearName(o.gear!)}`;
		case 'stumble':
			return 'Agility, to stay standing';
		case 'grip':
			return o.tn
				? `Strength of ${o.tn}, to keep hold of what was struck`
				: `Strength, to keep hold: hit in the ${o.value === -4 ? 'hand' : 'arm'}`;
	}
}

/** Why a Finishing Move may not be the sure thing it usually is (SWADE p. 101). */
export function finishDoubts(
	x: Fighter,
	t: Combatant,
	arm: Arm,
	hurts: (arm: Arm, text: string) => boolean
): string[] {
	const s = t.state;
	const proof = x.traits.find((w) => w.id === 'invulnerability');
	return [
		...(s.incapacitated || s.bound || s.stunned
			? []
			: [`${t.name} is not Incapacitated, Bound or Stunned. Only the completely helpless can be.`]),
		...(s.bound && !s.incapacitated && !s.stunned
			? ['It is Bound, not unconscious: is there a chance of escape?']
			: []),
		...(proof && !hurts(arm, proof.text ?? '')
			? [`It is Invulnerable${proof.text ? ` (${proof.text})` : ''}, and this cannot Wound it.`]
			: []),
		...(x.natural > 0 ? ['It is naturally armored.'] : [])
	];
}
