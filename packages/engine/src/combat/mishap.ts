/** Section 7's Critical Failure table, and Backlash for a power that goes wrong (SWADE p. 151). */
import { makeRoll, rollText, type Draft } from './draft.ts';
import type { Arm } from './fighter.ts';
import type { AttackMatter, TableDice } from './matter.ts';
import { weaponToughness } from './hands.ts';
import { active, attributeNow, selfMods, wearOf } from './mods.ts';
import { ace, bestOf, plusses, readDamage, sum, type Roller } from './roll.ts';

export function mishap(d: Draft, m: AttackMatter, id: string, typed: TableDice): void {
	const c = d.get(id);
	const { arm } = m;
	if (arm.skill === 'arcane') {
		backlash(d, id);
		return;
	}
	const n = typed.table ?? d.roll(6) + d.roll(6);
	const say = (text: string) => d.say(`${c.name}, Critical Failure ${n}: ${text}.`);
	/** Agility at −2 to keep hold, or to stay up. */
	const steady = () => {
		const mods = [
			...active(selfMods(d.f, d.get(id), 'agility'), [], []),
			{ value: -2, reason: 'the table' }
		];
		const r = makeRoll(d, [id], 'agility', mods, false, typed.second);
		const total = bestOf(r.roll) + plusses(mods);
		return { ok: total >= 4 && !r.roll.crit, text: `Agility ${total} (${rollText(r.roll)})` };
	};
	if (n <= 2) {
		d.patch(id, { fatigue: Math.min(3, c.state.fatigue + 1) });
		return say('Bumps and Bruises, a level of Fatigue');
	}
	if (n === 3) {
		d.patch(id, { distracted: true, vulnerable: true });
		return say('Distracted and Vulnerable until the end of its next turn');
	}
	if (n <= 5) {
		d.patch(id, { distracted: true });
		return say('Distracted until the end of its next turn');
	}
	if (n <= 8) {
		if (arm.natural) return say('weapon failure, but it has none in hand');
		if (arm.skill === 'fighting') return say(strain(d, id, arm, typed));
		d.patch(id, { faults: { [arm.gun ?? arm.gear!]: 'jammed' } });
		return say(
			`${arm.name} jams; a ${arm.skill === 'shooting' ? 'Shooting' : 'Trait'} roll as an action clears it`
		);
	}
	if (n <= 10) {
		d.patch(id, { vulnerable: true });
		return say('Vulnerable until the end of its next turn');
	}
	const kept = steady();
	if (n === 11) {
		if (kept.ok || arm.natural) {
			d.patch(id, { distracted: true });
			return say(`nearly drops ${arm.name}, and is Distracted; ${kept.text}`);
		}
		// The whole of it is out of reach, the butt of a rifle too.
		d.patch(id, { faults: { [arm.gear!]: 'dropped' } });
		return say(`drops ${arm.name}; ${kept.text}`);
	}
	d.patch(id, kept.ok ? { vulnerable: true } : { prone: true });
	say(`${kept.ok ? 'stumbles, and is Vulnerable' : 'falls Prone'}; ${kept.text}`);
}

/** A hand weapon put to the test: Strength and its own die, with nothing added. */
function strain(d: Draft, id: string, arm: Arm, typed: TableDice): string {
	const c = d.get(id);
	const against = weaponToughness(arm);
	const total = typed.part ?? strainDice(d, id, arm, d.roll);
	const gear = arm.gear!;
	const wear = Math.min(10, wearOf(c, gear) + 1);
	d.patch(id, {
		wear: { [gear]: wear },
		...(total > against ? { faults: { [gear]: 'broken' } } : {})
	});
	return `${arm.name} takes ${total} against its Toughness of ${against}${total > against ? ' and breaks' : ''}, now at Wear ${wear}`;
}
function strainDice(d: Draft, id: string, arm: Arm, roll: Roller): number {
	const strength = attributeNow(d.sheet(id), d.get(id).state, 'strength').die;
	const [, ...own] = readDamage(arm.damage).dice;
	return sum([strength, ...own].map((sides) => sum(ace(sides, roll))));
}

/** The powers it has up end, and it takes Fatigue (SWADE p. 151). */
export function backlash(d: Draft, id: string): void {
	const c = d.get(id);
	d.patch(id, { fatigue: Math.min(3, c.state.fatigue + 1) });
	d.say(
		`Backlash: ${c.name} takes a level of Fatigue, and every power it has up ends (SWADE p. 151).`
	);
}
