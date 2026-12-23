/**
 * What a hit does (SWADE pp. 93–96, Section 7): the armor where it lands, the damage it rolls,
 * Shaken and Wounds, injuries, and what becomes of the armor.
 */

import { has, layered, traitOf, type Arm, type Fighter, type Place } from './fighter.ts';
import { itemToughness } from './hands.ts';
import type { AttackMatter, Blow, Called, Damage, Shot, TableDice } from './matter.ts';
import { attributeNow, hasJoker, leaderOf, resistance, wearOf, type Mod } from './mods.ts';
import { readDamage, sum, type DamageDice, type Plus, type Roller } from './roll.ts';
import { isVulnerable, type PlayState, type StatePatch } from './state.ts';
import { fighterOf, type Combatant, type Fight } from './table.ts';

const mod = (key: string, value: number, reason: string, on = true): Mod => ({
	key,
	value,
	reason,
	on
});

// ---- armor ------------------------------------------------------------------------------

export const placeOf = (called: Called | undefined): Place =>
	called === 'arm' || called === 'hand'
		? 'arms'
		: called === 'leg'
			? 'legs'
			: called === 'head' || called === 'face'
				? 'head'
				: 'torso';

/** Which of a vest's two plates a hit meets. */
export const plateKey = (key: string, behind: boolean) => (behind ? `${key}|back` : key);

export interface Protection {
	/** Before AP. */
	armor: number;
	ballistic: boolean;
	/** The piece the hit falls on, for Wear. */
	struck?: string;
	plate?: { key: string; breaks: number };
}

/** The armor a hit meets there: natural, the best worn piece and half of one more (p. 65). */
export function protection(t: Combatant, x: Fighter, shot: Shot, blow: Blow = {}): Protection {
	const place = placeOf(shot.called);
	// A shot at the face goes in under an open helmet.
	const worn = (shot.called === 'face' ? [] : x.worn)
		.filter((w) => w.covers.includes(place) && wearOf(t, w.key) < 10)
		.map((w) => {
			const side = plateKey(w.key, blow.behind ?? false);
			const ruined = w.breaks !== undefined && t.state.plates.includes(side);
			// Behind a ruined plate there is still the vest: +2 (Section 7).
			const now = (ruined ? 2 : w.armor) - (wearOf(t, w.key) >= 8 ? 1 : 0);
			return { ...w, side, ruined, now: Math.max(0, now) };
		})
		.sort((a, b) => b.now - a.now);
	const best = worn[0];
	return {
		armor: (blow.armor ?? x.natural + layered(worn.map((w) => w.now))) + (blow.obstacle ?? 0),
		ballistic: blow.ballistic ?? worn.some((w) => w.ballistic),
		...(best ? { struck: best.key } : {}),
		...(best && best.breaks !== undefined && !best.ruined
			? { plate: { key: best.side, breaks: best.breaks } }
			: {})
	};
}

// ---- damage ------------------------------------------------------------------------------

/** Shot does 3d6 at Short Range, 2d6 at Medium and 1d6 at Long (SWADE p. 105). */
const SPREAD = { short: 3, medium: 2, long: 1, extreme: 1 };

/** A round that ballistic fabric slows: a slug does not count at Short Range (Section 7). */
const isSlow = (arm: Arm, m: AttackMatter, shot: Shot) =>
	SHOTGUN.test(arm.damage) && m.options.slugs ? shot.range !== 'short' : arm.velocity === 'LV';
const SHOTGUN = /^1[–-]3d6$/;

/** The dice of a hit, the wielder's Strength among them. */
export function damageDice(f: Fight, m: AttackMatter, shot: Shot): DamageDice {
	const { arm, options: o } = m;
	const c = f.combatants.find((x) => x.id === shot.by);
	const t = f.combatants.find((x) => x.id === shot.to);
	const x = c && f.fighters[`${c.characterId}@${c.version}`];
	const y = t && f.fighters[`${t.characterId}@${t.version}`];
	const d = SHOTGUN.test(arm.damage)
		? o.slugs
			? { dice: [10, 10], flat: 0 }
			: { dice: Array.from({ length: SPREAD[shot.range ?? 'short'] }, () => 6), flat: 0 }
		: readDamage(arm.damage);
	const dice = [...d.dice];
	if (arm.strength && c && x && dice.length) dice[0] = attributeNow(x, c.state, 'strength').die;
	if (shot.raises > 0 && !shot.plain) {
		const better = arm.skill === 'fighting' && x;
		dice.push(better && has(x, 'master-of-arms') ? 10 : better && has(x, 'weapon-master') ? 8 : 6);
	}
	if (x && y && !shot.item && has(x, 'giant-killer') && y.size - x.size >= 3) dice.push(6);
	return { ...d, dice };
}

/** Whether what struck it is what can hurt it, as far as the sheet says. */
export function canHurt(arm: Arm, text: string): boolean {
	const t = text.toLowerCase();
	if (/silver/.test(t) && arm.silver) return true;
	if (/magic/.test(t) && arm.skill === 'arcane') return true;
	// Forged hand weapons are steel; so is the core of a 5.56mm round.
	if (/\biron\b|steel/.test(t))
		return (
			(arm.skill !== 'arcane' && arm.skill !== 'shooting' && !arm.natural && !arm.silver) ||
			(arm.skill === 'shooting' && /^(M4|M16|M249)/.test(arm.name) && !arm.silver)
		);
	return false;
}
/** "Silver: +4 damage": what a Weakness adds, when it names a number. */
const extraFor = (text: string) => Number(/\+(\d+) damage/.exec(text)?.[1] ?? 0);

/** What is only for flesh: a thing has no vitals, no Weakness, and no armor but itself (p. 98). */
const FLESH = ['vital', 'drop', 'assassin', 'resistance', 'ballistic', 'halved'];
export function damageMods(f: Fight, m: AttackMatter, shot: Shot, blow: Blow = {}): Mod[] {
	const all = modsOnFlesh(f, m, shot, blow);
	if (!shot.item) return all;
	return all.filter((x) => !FLESH.includes(x.key) && !x.key.startsWith('weakness:'));
}
function modsOnFlesh(f: Fight, m: AttackMatter, shot: Shot, blow: Blow): Mod[] {
	const { arm, options: o } = m;
	const c = f.combatants.find((x) => x.id === shot.by);
	const t = f.combatants.find((x) => x.id === shot.to)!;
	const y = fighterOf(f, t);
	const x = c && f.fighters[`${c.characterId}@${c.version}`];
	const melee = arm.skill === 'fighting';
	const arcane = arm.skill === 'arcane';
	const out: Mod[] = [];
	const vital = shot.called === 'head' || shot.called === 'face' || shot.called === 'vitals';
	const weak = y.traits.filter((w) => w.id === 'weakness');
	if (vital) {
		const headed = shot.called !== 'vitals' && weak.some((w) => /head/i.test(w.text ?? ''));
		const immune =
			!headed && (['undead', 'elemental', 'redundant-organs'] as const).find((id) => has(y, id));
		out.push(
			mod(
				'vital',
				4,
				immune
					? `Called Shot, but it has no vitals to hit (${traitOf(y, immune)!.name})`
					: `Called Shot, ${shot.called}`,
				!immune
			)
		);
	}
	if (shot.drop) out.push(mod('drop', 4, 'The Drop'));
	if (melee && o.wild) out.push(mod('wild', 2, 'Wild Attack'));
	if (o.doubleTap) out.push(mod('double-tap', o.burst ? 2 : 1, 'Double Tap'));
	else if (o.burst) out.push(mod('burst', 1, 'Three-Round Burst'));
	if (o.barrels) out.push(mod('barrels', 4, 'both barrels'));
	if (c && hasJoker(f, c)) out.push(mod('joker', 2, 'the Joker'));
	if (c && x) {
		if (has(x, 'assassin') && (shot.drop || isVulnerable(t.state)))
			out.push(mod('assassin', 2, 'Assassin'));
		if (has(x, 'dont-get-im-riled') && melee && c.state.wounds)
			out.push(mod('riled', c.state.wounds, "Don't Get 'im Riled!"));
		if (has(x, 'power-punch') && melee) out.push(mod('power-punch', 4, 'Power Punch'));
		if (has(x, 'hells-wrath') && arcane) out.push(mod('hells-wrath', 2, "Hell's Wrath"));
		if (has(x, 'grim-servant-o-death')) out.push(mod('grim-servant', 1, "Grim Servant o' Death"));
		const leader = melee && leaderOf(f, c, 'fervor');
		if (leader) out.push(mod('fervor', 1, `Fervor (${leader.name})`));
	}
	weak.forEach((w, i) => {
		const n = extraFor(w.text ?? '');
		if (n) out.push(mod(`weakness:${i}`, n, w.name, canHurt(arm, w.text ?? '')));
	});
	if (arcane) out.push(...resistance(y));
	if (isSlow(arm, m, shot) && protection(t, y, shot, blow).ballistic)
		out.push(mod('ballistic', -4, 'ballistic armor against a low-velocity round'));
	if (has(y, 'demon'))
		out.push(mod('halved', 0, 'half damage from anything but magic and cold iron', !arcane));
	const once = c && x && firstOfRound(f, c, x, arm);
	if (once) out.push(mod('doubled', 0, `${once.name}: double damage`, !c.used[once.id]));
	return out;
}

/** Dead Shot and Mighty Blow: with a Joker, the round's first hit does double damage. */
export function firstOfRound(f: Fight, c: Combatant, x: Fighter, arm: Arm) {
	if (!hasJoker(f, c)) return undefined;
	return traitOf(x, arm.skill === 'fighting' ? 'mighty-blow' : 'dead-shot');
}

export const hasHardy = (x: Fighter) => has(x, 'hardy');

/** Toughness there with nothing worn. Hold the Line stiffens a leader's Extras (p. 45). */
export function bareToughness(f: Fight, t: Combatant, x: Fighter): number {
	return x.toughness + (leaderOf(f, t, 'hold-the-line') ? 1 : 0);
}

/** Work out a hit's damage from dice already rolled. */
export function damageOf(
	f: Fight,
	m: AttackMatter,
	shot: Shot,
	dice: Damage['dice'],
	mods: Plus[],
	is: { doubled: boolean; halved: boolean; proof: boolean },
	blow: Blow = {}
): Damage {
	const t = f.combatants.find((x) => x.id === shot.to)!;
	const y = fighterOf(f, t);
	const p = protection(t, y, shot, blow);
	let total = sum(dice.map((d) => sum(d.faces))) + sum(mods.map((x) => x.value));
	if (is.doubled) total *= 2;
	if (is.halved) total = Math.floor(total / 2);
	const armor = Math.max(0, p.armor - m.arm.ap);
	const item = shot.item && y.arms.find((a) => a.gear === shot.item!.key);
	if (shot.item)
		return {
			dice,
			mods,
			...(is.doubled ? { doubled: true } : {}),
			total: Math.max(0, total),
			armor: 0,
			toughness: (item ? itemToughness(item) : 10) + (blow.obstacle ?? 0),
			place: 'arms',
			...(Object.keys(blow).length ? { blow } : {})
		};
	return {
		dice,
		mods,
		...(is.doubled ? { doubled: true } : {}),
		...(is.halved ? { halved: true } : {}),
		...(is.proof ? { proof: true } : {}),
		total: Math.max(0, total),
		armor,
		toughness: bareToughness(f, t, y) + armor,
		place: placeOf(shot.called),
		...(p.struck ? { struck: p.struck } : {}),
		...(p.plate ? { plate: p.plate } : {}),
		...(Object.keys(blow).length ? { blow } : {})
	};
}

export const WOUND_CAP = 4;
export interface Outcome {
	shaken: boolean;
	/** Before Soak. */
	wounds: number;
}
/** Shaken and Wounds (SWADE p. 94). */
export function outcomeOf(d: Damage, s: PlayState, x: Fighter): Outcome {
	if (d.total < d.toughness) return { shaken: false, wounds: 0 };
	if (d.proof) return { shaken: true, wounds: 0 };
	const raises = Math.floor((d.total - d.toughness) / 4);
	const again = !raises && s.shaken && !hasHardy(x) ? 1 : 0;
	return { shaken: true, wounds: Math.min(WOUND_CAP, raises + again) };
}

// ---- injuries --------------------------------------------------------------------------

/** The Injury Table (SWADE p. 95), at the place aimed for when there was one (Section 7). */
export function injuryFor(
	called: Called | undefined,
	roll: Roller,
	typed: TableDice = {}
): { name: string; text: string } {
	const place =
		called === 'arm' || called === 'hand'
			? 3
			: called === 'leg'
				? 10
				: called === 'head' || called === 'face'
					? 12
					: called === 'vitals'
						? 5
						: (typed.injury ?? roll(6) + roll(6));
	const rolled = called ? '' : `Injury Table ${place}: `;
	const part = () => typed.part ?? roll(6);
	if (place === 2) return { name: 'Unmentionables', text: `${rolled}Unmentionables` };
	if (place <= 4) return { name: 'Arm: useless', text: `${rolled}an arm is useless` };
	if (place <= 9) {
		const n = part();
		const [name, a] =
			n <= 2 ? ['Broken', 'Agility'] : n <= 4 ? ['Battered', 'Vigor'] : ['Busted', 'Strength'];
		return {
			name: `Guts, ${name}: ${a} down a die`,
			text: `${rolled}Guts, ${n}: ${name}, ${a} down a die`
		};
	}
	if (place <= 11) return { name: 'Leg: Slow', text: `${rolled}a leg, and is Slow` };
	const n = part();
	const [name, what] =
		n <= 3
			? ['Hideous Scar', 'Ugly (Major)']
			: n <= 5
				? ['Blinded', 'loses an eye']
				: ['Brain Damage', 'Smarts down a die'];
	return { name: `Head, ${name}: ${what}`, text: `${rolled}Head, ${n}: ${name}, ${what}` };
}

// ---- taking a hit --------------------------------------------------------------------------

export interface Taken {
	patch: StatePatch;
	/** Wear it gained, by thing. */
	gained: Record<string, number>;
	owes?: { roll: 'incapacitated'; injury?: string };
	text: string;
}

/** Everything that follows once the GM takes a hit. */
export function takeHit(
	f: Fight,
	m: AttackMatter,
	shot: Shot,
	roll: Roller,
	typed: TableDice = {}
): Taken {
	const t = f.combatants.find((x) => x.id === shot.to)!;
	const x = fighterOf(f, t);
	const d = shot.damage!;
	const { shaken, wounds } = outcomeOf(d, t.state, x);
	const said: string[] = [`${d.total} damage against Toughness ${d.toughness}`];
	const patch: StatePatch = {};
	const gained: Record<string, number> = {};
	const left = Math.max(0, wounds - (shot.soak?.removed ?? 0));
	if (shot.soak) said.push(shot.soak.text);

	if (!shaken) said.push('no effect');
	else if (wounds && !left) {
		// Soaking them all shakes it off too, even from before (SWADE p. 96).
		patch.shaken = false;
		said.push('no Wounds, and not Shaken');
	} else {
		patch.shaken = true;
		if (!left) said.push(d.proof ? 'Shaken, and nothing more: it is Invulnerable' : 'Shaken');
	}

	let injury: string | undefined;
	let owes: Taken['owes'];
	if (left) {
		const now = t.state.wounds + left;
		patch.wounds = Math.min(99, now);
		const down = now > t.profile.maxWounds;
		said.push(
			`${left} ${left === 1 ? 'Wound' : 'Wounds'}${down ? ', and is Incapacitated' : ', and Shaken'}`
		);
		if (t.profile.wildCard) {
			const hurt = injuryFor(shot.called, roll, typed);
			injury = hurt.name;
			said.push(hurt.text);
			patch.injuries = [
				...t.state.injuries,
				{ name: `${hurt.name}${down ? '' : UNTIL.healed}` }
			].slice(-20);
			if (down) owes = { roll: 'incapacitated', injury };
		}
	}

	// What it did to the armor (Section 7).
	if (d.plate) {
		const slow = isSlow(m.arm, m, shot) || m.arm.skill !== 'shooting' || !m.arm.velocity;
		if (left) {
			patch.plates = [...t.state.plates, d.plate.key];
			said.push('the plate is ruined');
		} else if (!slow) {
			const n = typed.plate ?? roll(6);
			const cracked = n <= d.plate.breaks;
			if (cracked) patch.plates = [...t.state.plates, d.plate.key];
			said.push(`the plate ${cracked ? 'cracks and is ruined' : 'holds'} (${n})`);
		}
	}
	if (left && shot.raises > 0) {
		const shield = x.shield && !t.state.faults[x.shield.key] ? x.shield.key : undefined;
		const n = shield && d.struck ? (typed.shield ?? roll(6)) : 0;
		// A plate breaks instead; with it gone already, the vest behind it takes the Wear.
		const took = n && n <= 4 ? shield : d.plate ? undefined : d.struck;
		if (took) {
			const wear = Math.min(10, wearOf(t, took) + 1);
			patch.wear = { [took]: wear };
			gained[took] = 1;
			said.push(`${took.replace(/^worn:/, '')} at Wear ${wear}`);
		}
	}
	return { patch, gained, ...(owes ? { owes } : {}), text: said.join('; ') };
}

/** How long an injury lasts, as the Vigor roll decides (SWADE p. 95). */
export const UNTIL = {
	healed: ' (until healed)',
	day: ' (a day)',
	ever: ' (permanent)'
};
