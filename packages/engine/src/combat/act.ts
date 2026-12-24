/**
 * Attacks and rolls in a fight. Each ask is worked out here once, dice and all, and written into
 * a step as what it did; nothing is worked out again when the fight is replayed.
 */
import {
	canHurt,
	damageDice,
	damageMods,
	damageOf,
	firstOfRound,
	outcomeOf,
	takeHit
} from './damage.ts';
import { breaks, held, isOwed, owedAt } from './hands.ts';
import { has, traitOf, UNARMED, type Arm, type AutoTrait, type Fighter } from './fighter.ts';
import {
	AttackOptions,
	unsettled,
	type AskOf,
	type AttackMatter,
	type CheckMatter,
	type Matter,
	type RollAsk,
	type Rolled,
	type Shot,
	type TableDice,
	type Target
} from './matter.ts';
import {
	ableToAct,
	contest,
	copy,
	Draft,
	makeRoll,
	raiseText,
	rollText,
	type ActStep
} from './draft.ts';
import { accept, letGo } from './effects.ts';
import { mishap } from './mishap.ts';
import {
	active,
	attackerMods,
	checkMods,
	CALLED_SHOTS,
	diceFor,
	fearOf,
	isOn,
	pushesWith,
	resistMods,
	resistsWith,
	roundsFor,
	runMods,
	selfMods,
	soakMods,
	targetMods,
	targetNumber,
	traitDie,
	traitName,
	TRAIT_FOR,
	wearOf
} from './mods.ts';
import {
	ace,
	assign,
	bestOf,
	diceText,
	dieRoll,
	plusses,
	plusText,
	raisesOver,
	readDamage,
	rollTrait,
	signed,
	sum,
	type Plus,
	type Roller
} from './roll.ts';
import { actsOf, attackCost, cannotLoad, checkCost, RECOVERS } from './actions.ts';
import { isCold, lightMods } from './light.ts';
import { fire, gearName, loadedIn } from './state.ts';
import { fighterOf, FightError, list, type Combatant, type Fight } from './table.ts';

export function planRoll(f: Fight, ask: RollAsk, roll: Roller): ActStep & { text: string } {
	const step = work(f, ask, roll);
	if (ask.type === 'finish') return { ...step, finished: { by: ask.by, to: ask.to } };
	const begins = ask.type === 'attack' || ask.type === 'check' || ask.type === 'cast';
	return begins ? { ...step, begins } : step;
}

function work(f: Fight, ask: RollAsk, roll: Roller): ActStep & { text: string } {
	const d = new Draft(f, roll);
	const begins = ['attack', 'check', 'cast', 'finish', 'forgo'].includes(ask.type);
	if (begins && unsettled(f.matter))
		throw new FightError('Finish what is on the table first, or close it.');
	const m = f.matter ? copy(f.matter) : null;
	switch (ask.type) {
		case 'attack':
			return d.step(attack(d, ask));
		case 'cast':
			return d.step(cast(d, ask));
		case 'check':
			return d.step(check(d, ask));
		case 'catch':
			return d.step(caught(d, onTable(m), ask));
		case 'damage':
			return d.step(damage(d, onTable(m), ask));
		case 'redamage':
			return d.step(redamage(d, onTable(m), ask));
		case 'soak':
			return d.step(soak(d, onTable(m), ask));
		case 'take':
			return d.step(take(d, onTable(m), ask.shots, ask.typed));
		case 'waive': {
			const a = onTable(m);
			for (const i of ask.shots) open(a, i).done = 'let go';
			d.say(`${ask.shots.length === 1 ? 'A hit was' : `${ask.shots.length} hits were`} let go.`);
			return d.step(a);
		}
		case 'swap': {
			const a = onTable(m);
			const shot = open(a, ask.shot);
			const [from, to] = [d.get(shot.to), d.get(ask.to)];
			ableToAct(to);
			if (shot.item) throw new FightError('It is a weapon that was struck.');
			if (from.id === to.id || from.side !== to.side)
				throw new FightError('Only an ally can take the blow.');
			shot.to = to.id;
			delete shot.damage;
			delete shot.soak;
			d.say(`${to.name} took the blow meant for ${from.name} (SWADE p. 138).`);
			return d.step(a);
		}
		case 'reroll':
			return d.step(reroll(d, m, ask));
		case 'conviction':
			return d.step(conviction(d, m, ask));
		case 'mishap': {
			const a = onTable(m);
			if (!a.mishaps.includes(ask.by)) throw new FightError('That has been settled.');
			const before = d.said.length;
			mishap(d, a, ask.by, ask.typed ?? {});
			a.notes.push(...d.said.slice(before));
			a.mishaps = a.mishaps.filter((x) => x !== ask.by);
			return d.step(a);
		}
		case 'accept': {
			if (m?.kind !== 'check' || m.done !== undefined)
				throw new FightError('There is no roll waiting to be accepted.');
			return d.step(accept(d, m, ask.typed ?? {}));
		}
		case 'close':
			if (!m) throw new FightError('There is nothing to close.');
			d.say(`${m.title}: ${unsettled(m) ? 'closed as it stood' : 'done'}.`);
			return d.step(null);
		case 'finish':
			return d.step(finish(d, ask));
		case 'forgo': {
			const c = d.get(ask.id);
			if (!c.owes[ask.owed]) throw new FightError(`${c.name} owes no such roll.`);
			d.set({ id: c.id, owes: c.owes.filter((_, i) => i !== ask.owed) });
			d.say(`${c.name} was let off a roll it owed.`);
			return d.step(m);
		}
		case 'unshake': {
			const c = d.get(ask.id);
			if (!c.state.shaken) throw new FightError(`${c.name} is not Shaken.`);
			const paid = d.pay(ask.paidBy, c.id);
			d.patch(c.id, { shaken: false });
			d.say(`${c.name} spent ${paid} and is no longer Shaken.`);
			return d.step(m);
		}
		case 'posture': {
			const c = d.get(ask.id);
			ableToAct(c);
			const has = c.posture.includes(ask.posture);
			const on = ask.turn || !has;
			d.set({
				id: c.id,
				posture: !on
					? c.posture.filter((p) => p !== ask.posture)
					: has
						? c.posture
						: [...c.posture, ask.posture],
				...(ask.turn ? { acts: { ...actsOf(c), of: 1, spent: 1, rolled: true } } : {})
			});
			const word = ask.posture === 'defend' ? 'Defending: +4 Parry' : 'taking Aim';
			d.say(`${c.name} is ${on ? '' : 'no longer '}${word}.`);
			return d.step(m);
		}
	}
}

function onTable(m: Matter | null): AttackMatter {
	if (m?.kind !== 'attack') throw new FightError('There is no attack on the table.');
	return m;
}
function open(m: AttackMatter, i: number): Shot {
	const shot = m.shots[i];
	if (!shot) throw new FightError('There is no such hit.');
	if (shot.done) throw new FightError('That hit has been settled.');
	return shot;
}

// ---- attacking -----------------------------------------------------------------------

const NEEDS: [keyof AttackOptions, AutoTrait[], string][] = [
	['frenzy', ['frenzy', 'improved-frenzy'], 'Frenzy'],
	['sweep', ['sweep', 'improved-sweep'], 'Sweep'],
	['doubleTap', ['double-tap'], 'Double Tap'],
	['rapidFire', ['rapid-fire', 'improved-rapid-fire'], 'Rapid Fire']
];

/** What stops this attack altogether, in words; nothing when it can be made. */
export function cannotAttack(
	f: Fight,
	c: Combatant,
	arm: Arm,
	o: AttackOptions
): string | undefined {
	const x = fighterOf(f, c);
	const fault = c.state.faults[arm.gun ?? ''] ?? c.state.faults[arm.gear ?? ''];
	if (fault) return `${arm.name} is ${fault === 'stuck' ? 'jammed' : fault}.`;
	if (wearOf(c, arm.gear) >= 10) return `${arm.name} is at Wear 10 and does not work.`;
	for (const [option, traits, name] of NEEDS)
		if (o[option] && !traits.some((t) => has(x, t))) return `${c.name} does not have ${name}.`;
	const free: [string, AutoTrait[], string][] = [
		['first-strike', ['first-strike', 'improved-first-strike'], 'First Strike'],
		['counterattack', ['counterattack', 'improved-counterattack'], 'Counterattack']
	];
	for (const [option, traits, name] of free)
		if (o.free === option && !traits.some((t) => has(x, t)))
			return `${c.name} does not have ${name}.`;
	if (o.free !== 'no' && (o.frenzy || o.sweep || o.wild))
		return 'A free attack is a single plain one (SWADE p. 101).';
	if (o.frenzy && o.sweep) return 'Frenzy and Sweep do not go together (SWADE p. 45).';
	if ((o.frenzy || o.sweep) && arm.skill !== 'fighting') return 'That is for hand weapons.';
	if (o.doubleTap && (o.rapidFire || o.rof > 1))
		return 'Double Tap is for one shot, and not with Rapid Fire (SWADE p. 41).';
	if (o.burst && !arm.burst) return `${arm.name} does not fire bursts.`;
	if (o.rof > arm.rof) return `${arm.name} has a Rate of Fire of ${arm.rof}.`;
	const gun = arm.gun && c.profile.gear.guns.find((g) => g.key === arm.gun);
	const rounds = roundsFor(arm, o);
	if (gun && loadedIn(c.state, gun).loaded < rounds)
		return `${arm.name} has ${loadedIn(c.state, gun).loaded} loaded, and this takes ${rounds}.`;
	return undefined;
}

const byName = (x: Fighter, key: string): Arm => {
	const arm = x.arms.find((a) => a.key === key);
	if (!arm) throw new FightError('That weapon is no longer on the sheet.');
	return arm;
};

/** What of a target's an attack is aimed at, if not the middle of it. */
function aimedAt(d: Draft, t: Target): Pick<Shot, 'called' | 'item' | 'plain' | 'drop' | 'range'> {
	const at = { ...(t.drop ? { drop: true } : {}), range: t.range };
	if (t.called !== 'weapon') return { ...at, ...(t.called ? { called: t.called } : {}) };
	const y = d.get(t.id);
	const arm = held(d.sheet(t.id), y).find((a) => a.gear === t.item);
	if (!arm) throw new FightError(`Say which weapon in ${y.name}'s hands is aimed at.`);
	// A thing takes no bonus damage for a raise (SWADE p. 98).
	return { ...at, called: t.called, item: { key: arm.gear!, name: arm.name }, plain: true };
}

function attack(d: Draft, ask: AskOf<'attack'>): AttackMatter {
	const { options: o } = ask;
	const arm = byName(d.sheet(ask.by[0]!), ask.arm);
	const template = readDamage(arm.damage).template ?? (o.suppress ? 'MBT' : undefined);
	if (o.suppress && (arm.skill !== 'shooting' || arm.rof < 2))
		throw new FightError('Suppressive fire takes a Rate of Fire of 2 or more (SWADE p. 107).');
	if (!ask.at.length) throw new FightError('Say who is attacked.');
	if (new Set(ask.by).size !== ask.by.length) throw new FightError('Each attacks once.');
	if (template && ask.by.length > 1) throw new FightError('One at a time, with a template.');
	const m: AttackMatter = {
		kind: 'attack',
		title: '',
		arm,
		options: o,
		rolls: [],
		shots: [],
		mishaps: [],
		notes: []
	};
	ask.by.forEach((id, i) => {
		const c = d.get(id);
		ableToAct(c);
		const mine = byName(d.sheet(id), ask.arm);
		const no = cannotAttack(d.f, c, mine, o);
		if (no) throw new FightError(no);
		const n = diceFor(mine, o);
		// One attacker spreads its dice; several share the targets out between them.
		const at =
			ask.by.length > 1
				? Array.from({ length: n }, () => ask.at[i % ask.at.length]!)
				: template
					? [ask.at[0]!]
					: o.sweep
						? ask.at
						: ask.at.flatMap((t) => Array.from({ length: t.dice }, () => t));
		if (!o.sweep && !template && at.length > n)
			throw new FightError(`This attack has ${n} ${n === 1 ? 'die' : 'dice'}, not ${at.length}.`);
		const own = attackerMods(d.f, c, mine, o);
		const shots = at.map((t, k): Shot => {
			const foe = d.get(t.id);
			const mods = [...own, ...targetMods(d.f, c, foe, mine, o, t)];
			return {
				by: id,
				to: t.id,
				roll: i,
				die: o.sweep || template ? 0 : k,
				tn: template ? (t.tn ?? 4) : targetNumber(d.f, foe, mine, o, t, ask.flip),
				mods: active(mods, ask.flip, ask.extra),
				total: 0,
				raises: -1,
				...aimedAt(d, t)
			};
		});
		const r = rollTrait(mine.die, n, c.profile.wildCard ? 6 : 0, d.roll, ask.typed?.[i]);
		m.rolls.push({ by: id, roll: r, tries: 1 });
		if (template) m.area = { template, aim: shots[0]!, caught: false };
		else m.shots.push(...shots);

		const gun = mine.gun && c.profile.gear.guns.find((g) => g.key === mine.gun);
		d.patch(id, {
			...(gun ? fire(c.state, gun, roundsFor(mine, o)) : {}),
			// Left open until the end of its next turn (SWADE pp. 104, 109).
			...((o.wild && mine.skill === 'fighting') || o.engaged ? { vulnerable: true } : {})
		});
		if (c.posture.includes('aim'))
			d.set({ id, posture: d.get(id).posture.filter((p) => p !== 'aim') });
		d.spendBoosts(id, mine.skill);
		if (o.frenzy) d.use(id, 'frenzy');
		if (o.sweep) d.use(id, 'sweep');
		if (o.rapidFire) d.use(id, 'rapid-fire');
		const cost = attackCost(d.sheet(id), o);
		d.act(id, cost, Math.max(o.actions, cost), ask.counted);
		if (gun && c.loading?.[gun.key]) {
			const { [gun.key]: _, ...loading } = c.loading;
			d.set({ id, loading });
		}
		if (o.free === 'first-strike' || o.free === 'counterattack') d.use(id, o.free);
	});
	score(m);
	const names = list(ask.by.map((id) => d.get(id).name));
	const targets = template
		? [d.get(ask.at[0]!.id).name]
		: [...new Set(m.shots.map((s) => d.get(s.to).name))];
	m.title = `${names} ${o.suppress ? 'laid down fire at' : 'attacked'} ${list(targets)} with ${arm.name}`;
	d.say(`${m.title}: ${tell(d, m)}.`);
	remarks(d, m);
	return m;
}

/** Give every die its total, the Wild Die where it helps most. */
export function score(m: AttackMatter): void {
	m.mishaps = [];
	m.rolls.forEach(({ by, roll }, i) => {
		if (roll.crit) m.mishaps.push(by);
		const all = [...(m.area ? [m.area.aim] : []), ...m.shots].filter((s) => s.roll === i);
		const need = (s: Shot) => s.tn - plusses(s.mods);
		const shared = m.options.sweep || m.area;
		const totals = shared
			? undefined
			: assign(
					roll,
					roll.dice.map((_, k) => {
						const s = all.find((x) => x.die === k);
						return s ? need(s) : Infinity;
					})
				);
		for (const s of all) {
			if (s.evaded) continue;
			const best = totals ? totals[s.die ?? 0]! : bestOf(roll);
			s.total = best + plusses(s.mods);
			s.raises = roll.crit ? -1 : Math.max(-1, raisesOver(s.total, s.tn));
			// It missed by no more than the cover gave: it may go through it (p. 99).
			const cover = s.mods.find((x) => x.reason === 'cover')?.value ?? 0;
			if (s.raises < 0 && !roll.crit && s.total - cover >= s.tn) s.cover = true;
			else delete s.cover;
		}
	});
}

/** Two of a kind are told as one: "3 hits on Raider 2, one with a raise". */
function tell(d: Draft, m: AttackMatter): string {
	const rolls = m.rolls.map((r) => rollText(r.roll)).join('; ');
	const crits = m.mishaps.map((id) => `a Critical Failure for ${d.get(id).name}`);
	if (m.area && !m.shots.length)
		return [
			rolls,
			m.area.aim.raises < 0
				? 'off the mark'
				: `on target${raiseText(Math.min(1, m.area.aim.raises))}`,
			...crits
		].join('; ');
	const hits = m.shots.map((s) => {
		const plus = plusText(s.mods);
		return `${s.total} against ${s.tn} for ${d.get(s.to).name}${plus ? ` (${plus})` : ''}, ${s.raises < 0 ? (s.cover ? 'stopped by the cover' : 'a miss') : `a hit${raiseText(s.raises)}`}`;
	});
	return [rolls, ...hits, ...crits].join('; ');
}

const SPREAD: Record<string, number> = { short: 1, medium: 2, long: 3, extreme: 4 };
/** What the GM should bear in mind: strays, bystanders, a template that drifts. */
function remarks(d: Draft, m: AttackMatter): void {
	m.notes = [];
	const { arm, options: o } = m;
	if (m.area && m.area.aim.raises < 0 && !m.rolls[0]?.roll.crit) {
		if (m.area.template === 'Cone') m.notes.push('A cone that fails has no effect.');
		else if (!o.suppress) {
			const thrown = arm.skill === 'athletics';
			const by = d.roll(6) + (thrown ? 0 : d.roll(6));
			const far = by * (SPREAD[m.area.aim.range ?? 'short'] ?? 1);
			m.notes.push(
				`It drifts ${far}″ toward ${d.roll(12)} o'clock, and never more than half the distance (SWADE p. 97).`
			);
		}
	}
	if (arm.skill === 'shooting' || arm.skill === 'athletics') {
		const worst = o.rof > 1 || o.suppress || /^1[–-]3d6$/.test(arm.damage) ? 2 : 1;
		const strays = m.shots.filter((s) => {
			const die = m.rolls[s.roll]?.roll.dice[s.die ?? 0];
			return s.raises < 0 && die && die[0]! <= worst;
		}).length;
		if (strays)
			m.notes.push(
				`${strays === 1 ? 'A stray shot' : `${strays} stray shots`} may hit whoever is next to the target (SWADE p. 102).`
			);
	}
	for (const { by, roll } of m.rolls)
		if (roll.crit && has(d.sheet(by), 'grim-servant-o-death'))
			m.notes.push(`Grim Servant: ${d.get(by).name} hits the nearest ally with a raise.`);
	const twice = m.rolls.some((r) =>
		['shaken', 'stunned'].some((k) => d.get(r.by).state[k as 'shaken'])
	);
	if (twice) m.notes.push('Nobody Shaken or Stunned can attack on its own turn (SWADE p. 94).');
}

/** Whoever is under a template, or in the line of suppressive fire (SWADE pp. 97, 107). */
function caught(d: Draft, m: AttackMatter, ask: AskOf<'catch'>): AttackMatter {
	const { area, options: o } = m;
	if (!area) throw new FightError('That attack has no template.');
	if (area.caught) throw new FightError('Who was caught has been said.');
	area.caught = true;
	const roll = m.rolls[0]!.roll;
	const told: string[] = [];
	const most = o.rof + (o.rapidFire ? 1 : 0);
	let struck = 0;
	ask.who.forEach((id, i) => {
		const t = d.get(id);
		const shot: Shot = {
			by: area.aim.by,
			to: id,
			roll: 0,
			tn: 4,
			mods: area.aim.mods,
			total: area.aim.total,
			// One that drifted still goes off where it lands, without the raise.
			raises: Math.max(0, Math.min(1, area.aim.raises)),
			...(area.aim.range ? { range: area.aim.range } : {})
		};
		if (o.suppress) {
			shot.raises = roll.crit ? -1 : area.aim.raises;
			if (shot.raises < 0) return;
			d.patch(id, { distracted: true });
			if (shot.raises > 0 && struck < most) {
				struck++;
				shot.raises = 0;
				shot.plain = true;
				told.push(`${t.name} is hit and Distracted`);
			} else {
				shot.done = 'Distracted';
				told.push(`${t.name} is Distracted`);
			}
		} else if (ask.evade) {
			const x = d.sheet(id);
			const trait = traitDie(x, t.state, 'agility');
			const mods: Plus[] = [
				...active(selfMods(d.f, t, 'agility'), [], []),
				{ value: -2, reason: 'Evasion' },
				...(has(x, 'improved-dodge') ? [{ value: 2, reason: 'Improved Dodge' }] : [])
			];
			const r = rollTrait(trait.die, 1, t.profile.wildCard ? 6 : 0, d.roll, ask.typed?.[i]);
			const total = bestOf(r) + plusses(mods);
			d.spendBoosts(id, 'agility');
			const text = `${total} (${rollText(r)}, ${plusText(mods)})`;
			if (total >= 4 && !r.crit) {
				shot.evaded = text;
				shot.raises = -1;
				told.push(`${t.name} got clear with ${text}`);
			} else told.push(`${t.name} is caught, with ${text}`);
		} else told.push(`${t.name} is caught`);
		m.shots.push(shot);
	});
	d.say(told.length ? `${told.join('; ')}.` : 'Nobody was caught in it.');
	return m;
}

// ---- damage ----------------------------------------------------------------------------

function damage(d: Draft, m: AttackMatter, ask: AskOf<'damage'>): AttackMatter {
	const blow = {
		...(ask.behind ? { behind: true } : {}),
		...(ask.armor === undefined ? {} : { armor: ask.armor }),
		...(ask.ballistic === undefined ? {} : { ballistic: ask.ballistic }),
		...(ask.obstacle === undefined ? {} : { obstacle: ask.obstacle })
	};
	const told: string[] = [];
	ask.shots.forEach((i, n) => {
		const shot = open(m, i);
		if (shot.evaded) throw new FightError('That one got clear.');
		if (shot.damage) throw new FightError('Its damage has been rolled.');
		if (shot.raises < 0) {
			if (!shot.cover || ask.obstacle === undefined) throw new FightError('That was a miss.');
			// Through the cover it hits, without a raise.
			shot.raises = 0;
		}
		const t = d.get(shot.to);
		const y = d.sheet(shot.to);
		const mods = damageMods(d.f, m, shot, blow);
		const on = (key: string) => mods.some((x) => x.key === key) && isOn(mods, key, ask.flip);
		const doubled = on('doubled');
		const by = d.f.combatants.find((c) => c.id === shot.by);
		const once = doubled && by ? firstOfRound(d.f, by, fighterOf(d.f, by), m.arm)?.id : undefined;
		const proof = traitOf(y, 'invulnerability');
		const dice = damageDice(d.f, m, shot);
		const typed = ask.typed?.[n];
		const rolled =
			typed === undefined || typed === null
				? dice.dice.map((sides) => throwOne(d, shot, sides))
				: [{ sides: 0, faces: [typed] }];
		const all = [
			...(dice.flat ? [{ value: dice.flat, reason: 'its own' }] : []),
			...active(mods, ask.flip, ask.extra)
		];
		shot.damage = damageOf(
			d.f,
			m,
			shot,
			rolled,
			all,
			{
				doubled,
				halved: on('halved'),
				proof: Boolean(proof && !shot.item && !(ask.sure ?? canHurt(m.arm, proof.text ?? '')))
			},
			blow
		);
		if (once) d.use(shot.by, once);
		told.push(`${t.name}, ${damageText(shot)}`);
	});
	d.say(`Damage to ${told.join('; ')}.`);
	return m;
}

/** One die of damage, which Aces, unless it is a thing that is struck (SWADE p. 98). */
const throwOne = (d: Draft, shot: Shot, sides: number) => ({
	sides,
	faces: shot.item ? [d.roll(sides)] : ace(sides, d.roll)
});

/** "14 (2d8: 6, 4; +4 Called Shot, head) against Toughness 9". */
export function damageText(shot: Shot): string {
	const x = shot.damage!;
	const dice = x.dice.some((n) => !n.sides)
		? `${sum(x.dice.map((n) => sum(n.faces)))} on the dice`
		: `${diceText(x.dice.map((n) => n.sides))}: ${x.dice.map((n) => n.faces.join('+')).join(', ')}`;
	const plus = plusText(x.mods);
	return `${x.total} (${[dice, plus, x.doubled ? 'doubled' : '', x.halved ? 'halved' : ''].filter(Boolean).join('; ')}) against Toughness ${x.toughness}`;
}

function redamage(d: Draft, m: AttackMatter, ask: AskOf<'redamage'>): AttackMatter {
	const shot = open(m, ask.shot);
	const old = shot.damage;
	if (!old) throw new FightError('Roll its damage first.');
	const paid = d.pay(ask.paidBy, shot.by);
	const x = d.sheet(shot.by);
	const bonus =
		ask.paidBy !== 'free' && has(x, 'no-mercy') && !old.mods.some((p) => p.reason === 'No Mercy')
			? [{ value: 2, reason: 'No Mercy' }]
			: [];
	const sides = old.dice.some((n) => !n.sides)
		? damageDice(d.f, m, shot).dice
		: old.dice.map((n) => n.sides);
	const dice = ask.typed
		? [{ sides: 0, faces: [ask.typed] }]
		: sides.map((n) => throwOne(d, shot, n));
	const next = damageOf(
		d.f,
		m,
		shot,
		dice,
		[...old.mods, ...bonus],
		{ doubled: old.doubled ?? false, halved: old.halved ?? false, proof: old.proof ?? false },
		old.blow
	);
	const better = next.total > old.total;
	// A Soak already rolled stands: there is one for each attack, and a Benny went into it (SWADE p. 96).
	if (better) shot.damage = next;
	d.say(
		`${d.get(shot.by).name} rerolled the damage with ${paid}: ${next.total}${better ? '' : `, and kept the ${old.total}`}.`
	);
	return m;
}

function soak(d: Draft, m: AttackMatter, ask: AskOf<'soak'>): AttackMatter {
	const shot = open(m, ask.shot);
	const t = d.get(shot.to);
	const x = d.sheet(shot.to);
	if (!shot.damage) throw new FightError('Roll its damage first.');
	if (shot.item || !outcomeOf(shot.damage, t.state, x).wounds)
		throw new FightError('There are no Wounds to Soak.');
	if (shot.soak?.crit) throw new FightError('A Critical Failure cannot be rolled again.');
	if (ask.pp && !has(x, 'holy-unholy-warrior'))
		throw new FightError(`${t.name} cannot Soak with Power Points.`);
	if (ask.pp > t.state.powerPoints)
		throw new FightError(`${t.name} has ${t.state.powerPoints} Power Points.`);
	const paid = d.pay(ask.paidBy, t.id);
	const mods = active(soakMods(d.f, d.get(t.id), ask.pp), ask.flip, ask.extra);
	const { die } = traitDie(x, t.state, 'vigor');
	const r = rollTrait(die, 1, t.profile.wildCard ? 6 : 0, d.roll, ask.typed);
	const total = bestOf(r) + plusses(mods);
	const removed = r.crit ? 0 : Math.max(0, raisesOver(total, 4) + 1);
	d.spendBoosts(t.id, 'vigor');
	if (ask.pp) d.patch(t.id, { powerPoints: t.state.powerPoints - ask.pp });
	const kept = !r.crit && shot.soak && shot.soak.removed >= removed;
	const plus = plusText(mods);
	d.say(
		`${t.name} spent ${paid} to Soak: ${total} (${rollText(r)}${plus ? `, ${plus}` : ''}), ${r.crit ? 'a Critical Failure' : `Soaks ${removed}`}.`
	);
	if (!kept)
		shot.soak = {
			total,
			removed,
			...(r.crit ? { crit: true } : {}),
			text: `Soaked ${removed} with ${total}`
		};
	return m;
}

function take(d: Draft, m: AttackMatter, shots: number[], typed?: TableDice): AttackMatter {
	for (const i of shots) {
		const shot = open(m, i);
		if (!shot.damage) throw new FightError('Roll the damage first.');
		const t = d.get(shot.to);
		if (shot.item) {
			struck(d, shot);
			continue;
		}
		const taken = takeHit(d.f, m, shot, d.roll, typed);
		shot.done = taken.text;
		d.patch(t.id, taken.patch);
		const now = d.get(t.id);
		const wore = Object.entries(taken.gained);
		if (wore.length)
			d.set({
				id: t.id,
				gained: {
					...now.gained,
					...Object.fromEntries(wore.map(([k, n]) => [k, (now.gained[k] ?? 0) + n]))
				}
			});
		if (taken.owes) d.set({ id: t.id, owes: [...now.owes, taken.owes] });
		// Shaken or Wounded by a hit to the arm or the hand, it may drop what it holds (p. 100).
		const hurt = taken.patch.shaken && !now.state.incapacitated && !now.state.dead;
		if (
			hurt &&
			(shot.called === 'arm' || shot.called === 'hand') &&
			held(d.sheet(t.id), now).length
		)
			d.set({
				id: t.id,
				owes: [...now.owes, { roll: 'grip', value: CALLED_SHOTS[shot.called].value }]
			});
		d.say(`${t.name}: ${taken.text}.`);
		// A plate it broke does not stop the next one.
		for (const next of m.shots)
			if (next.to === t.id && !next.done && next.damage) {
				const x = next.damage;
				next.damage = damageOf(
					d.f,
					m,
					next,
					x.dice,
					x.mods,
					{ doubled: x.doubled ?? false, halved: x.halved ?? false, proof: x.proof ?? false },
					x.blow
				);
			}
	}
	return m;
}

/** A weapon that was hit: it breaks, or its owner has to keep hold of it (SWADE pp. 98, 100). */
function struck(d: Draft, shot: Shot): void {
	const t = d.get(shot.to);
	const { key, name } = shot.item!;
	const { total, toughness } = shot.damage!;
	const gone = !held(d.sheet(t.id), t).some((a) => a.gear === key);
	const broke = !gone && breaks(shot);
	const out = t.state.incapacitated || t.state.dead;
	if (broke) letGo(d, t.id, key, 'broken');
	else if (!gone && !out)
		d.set({ id: t.id, owes: [...t.owes, { roll: 'grip', tn: Math.max(1, total), gear: key }] });
	shot.done = `${total} damage to ${name}, Toughness ${toughness}: ${
		gone
			? 'no longer in hand'
			: broke
				? 'it breaks'
				: out
					? 'it holds'
					: `it holds, and takes a Strength roll of ${Math.max(1, total)} to keep`
	}`;
	d.say(`${t.name}: ${shot.done}.`);
}

/** The helpless are dispatched with a lethal weapon, with no roll (SWADE p. 101). */
function finish(d: Draft, ask: AskOf<'finish'>): null {
	const [c, t] = [d.get(ask.by), d.get(ask.to)];
	ableToAct(c);
	if (c.id === t.id) throw new FightError('Say whom it is done to.');
	if (t.state.dead) throw new FightError(`${t.name} is dead already.`);
	const arm = byName(d.sheet(c.id), ask.arm);
	if (arm.key === UNARMED) throw new FightError('That takes a lethal weapon (SWADE p. 101).');
	const o = AttackOptions.parse({});
	const no = cannotAttack(d.f, c, arm, o);
	if (no) throw new FightError(no);
	const gun = arm.gun && c.profile.gear.guns.find((g) => g.key === arm.gun);
	if (gun) d.patch(c.id, fire(c.state, gun, roundsFor(arm, o)));
	d.act(c.id, 1);
	d.set({ id: t.id, owes: [], patch: { incapacitated: true, dead: true } });
	d.say(`${c.name} dispatched ${t.name} with ${arm.name}: a Finishing Move.`);
	return null;
}

// ---- rerolls ---------------------------------------------------------------------------

/** How good a result is, to keep the better of two: raises first, then the total. */
const worth = (m: Matter, i: number, against: boolean): number => {
	if (m.kind === 'check') {
		const r = (against ? m.against : m.rolls)![i]!;
		return r.total;
	}
	const mine = [...(m.area ? [m.area.aim] : []), ...m.shots].filter((s) => s.roll === i);
	return (
		mine.reduce((n, s) => n + Math.min(1, s.raises), 0) * 10_000 +
		mine.reduce((n, s) => n + s.total, 0)
	);
};

function reroll(d: Draft, m: Matter | null, ask: AskOf<'reroll'>): Matter {
	if (!m) throw new FightError('There is no roll on the table.');
	const old =
		m.kind === 'attack' ? m.rolls[ask.roll] : (ask.against ? m.against : m.rolls)?.[ask.roll];
	if (!old) throw new FightError('There is no such roll.');
	if (
		m.kind === 'attack'
			? m.shots.some((s) => s.damage || s.done) || m.area?.caught
			: m.done !== undefined
	)
		throw new FightError('It is too late to roll that again.');
	if (old.roll.crit)
		throw new FightError('A Critical Failure cannot be rolled again (SWADE p. 88).');
	const id = 'by' in old ? old.by : old.who[0]!;
	const paid = d.pay(ask.paidBy, id);
	const elan = ask.paidBy !== 'free' && has(d.sheet(id), 'elan');
	const next = copy(m);
	const to =
		next.kind === 'attack'
			? next.rolls[ask.roll]!
			: (ask.against ? next.against! : next.rolls)[ask.roll]!;
	to.roll = rollTrait(
		old.roll.die,
		old.roll.dice.length,
		old.roll.wildSides ?? 0,
		d.roll,
		ask.typed
	);
	to.tries++;
	const plus = { value: 2, reason: 'Elan' };
	const add = (mods: Plus[]) => {
		if (elan && !mods.some((p) => p.reason === 'Elan')) mods.push(plus);
	};
	if (next.kind === 'attack') {
		for (const s of [...(next.area ? [next.area.aim] : []), ...next.shots])
			if (s.roll === ask.roll) add(s.mods);
		score(next);
	} else {
		add((to as Rolled).mods);
		scoreCheck(next);
	}
	const better =
		to.roll.crit || worth(next, ask.roll, ask.against) > worth(m, ask.roll, ask.against);
	const keep = better ? next : m;
	if (!better) old.tries++;
	d.say(
		`${d.get(id).name} rolled again with ${paid}: ${rollText(to.roll)}${to.roll.crit ? ', a Critical Failure, which stands' : better ? '' : ', and kept the first'}.`
	);
	if (keep.kind === 'attack') {
		if (better) {
			remarks(d, keep);
			d.say(`Now ${tell(d, keep)}.`);
		}
	} else if (better) d.say(`Now ${tellCheck(d, keep)}.`);
	if (keep.cast) charge(d, keep);
	return keep;
}

function conviction(d: Draft, m: Matter | null, ask: AskOf<'conviction'>): Matter {
	if (!m) throw new FightError('There is no roll on the table.');
	const spend = (id: string) => {
		const c = d.get(id);
		if (!c.state.conviction) throw new FightError(`${c.name} has no Conviction.`);
		d.patch(id, { conviction: c.state.conviction - 1 });
		const faces = dieRoll(6, d.roll, ask.typed);
		d.say(`${c.name} spent Conviction: ${signed(sum(faces))} (${faces.join('+')}).`);
		return { value: sum(faces), reason: 'Conviction' };
	};
	if (ask.shot !== undefined) {
		if (m.kind !== 'attack') throw new FightError('There is no attack on the table.');
		const shot = open(m, ask.shot);
		const x = shot.damage;
		if (!x) throw new FightError('Roll its damage first.');
		shot.damage = damageOf(
			d.f,
			m,
			shot,
			x.dice,
			[...x.mods, spend(shot.by)],
			{ doubled: x.doubled ?? false, halved: x.halved ?? false, proof: x.proof ?? false },
			x.blow
		);
		return m;
	}
	const i = ask.roll ?? 0;
	const r = m.rolls[i];
	if (!r) throw new FightError('There is no such roll.');
	if (r.roll.crit) throw new FightError('A Critical Failure stands.');
	if (m.kind === 'attack') {
		if (m.area?.caught || m.shots.some((s) => s.damage || s.done))
			throw new FightError('It is too late for that.');
		const plus = spend(m.rolls[i]!.by);
		for (const s of [...(m.area ? [m.area.aim] : []), ...m.shots])
			if (s.roll === i) s.mods.push(plus);
		score(m);
		d.say(`Now ${tell(d, m)}.`);
	} else {
		if (m.done !== undefined) throw new FightError('It is too late for that.');
		m.rolls[i]!.mods.push(spend(m.rolls[i]!.who[0]!));
		scoreCheck(m);
		d.say(`Now ${tellCheck(d, m)}.`);
	}
	if (m.cast) charge(d, m);
	return m;
}

// ---- every other roll --------------------------------------------------------------------

export function scoreCheck(m: CheckMatter): void {
	for (const r of m.against ?? []) r.total = bestOf(r.roll) + plusses(r.mods);
	m.rolls.forEach((r, i) => {
		r.total = bestOf(r.roll) + plusses(r.mods);
		// A power is resisted by each of its targets, and is cast whether or not they do.
		r.raises = contest(r, m.as === 'cast' ? undefined : m.against?.[i]);
	});
}

const CHECKS: Record<CheckMatter['as'], string> = {
	trait: 'rolled',
	unshake: 'tried to shake it off',
	unstun: 'tried to recover from being Stunned',
	bleeding: 'fought for life, Bleeding Out',
	incapacitated: 'was brought down',
	fear: 'faced the Fear',
	stun: 'resisted being Stunned',
	test: 'tested',
	support: 'lent Support',
	grapple: 'grappled with',
	crush: 'crushed',
	free: 'tried to break free',
	push: 'tried to push',
	footing: 'was Pushed',
	grip: 'fought to keep hold',
	fumble: 'fought to keep hold',
	stumble: 'fought to stay standing',
	heal: 'treated',
	regenerate: 'regenerated',
	unjam: 'tried to clear a jam',
	load: 'tried to reload on the run',
	patch: 'made a Hasty Repair',
	cast: 'cast'
};

/** What is done to somebody else. */
const DONE_TO: CheckMatter['as'][] = ['test', 'grapple', 'crush', 'push', 'heal'];

function check(d: Draft, ask: AskOf<'check'>): CheckMatter {
	const first = ask.who[0]!;
	const trait =
		TRAIT_FOR[ask.as] ??
		ask.trait ??
		(ask.as === 'push' ? pushesWith(d.sheet(first), d.get(first).state) : undefined);
	if (!trait) throw new FightError('Say which Trait is rolled.');
	if (new Set(ask.who).size !== ask.who.length) throw new FightError('Each rolls once.');
	const foe = ask.to ? d.get(ask.to) : undefined;
	if (ask.as === 'push' && trait !== 'strength' && trait !== 'athletics')
		throw new FightError('A Push is rolled with Strength or Athletics (SWADE p. 104).');
	if (DONE_TO.includes(ask.as) && !foe) throw new FightError('Say whom it is done to.');
	for (const id of ask.who) fits(d, ask, id);

	// Whoever is under the GM's hand may roll once for them all, with a Wild Die (p. 89).
	const parties = ask.group ? [ask.who] : ask.who.map((id) => [id]);
	const rolls = parties.map((who, i) => {
		const c = d.get(who[0]!);
		const mods = active(checkMods(d.f, c, ask, trait), ask.flip, ask.extra);
		return makeRoll(d, who, trait, mods, ask.group, ask.typed?.[i]);
	});
	const resist = resistsWith(d.f, ask, trait);
	const against =
		foe && resist
			? rolls.map((_, i) =>
					makeRoll(
						d,
						[foe.id],
						resist,
						active(resistMods(d.f, d.get(foe.id), resist, trait, ask.as), ask.flip, []),
						false,
						ask.typedAgainst?.[i]
					)
				)
			: undefined;
	for (const id of ask.who) {
		d.act(id, checkCost(ask), ask.actions, ask.counted);
		if (RECOVERS.includes(ask.as)) d.tried(id, ask.as, ask.counted);
	}
	const at = owedAt(d.get(first), ask.as, ask.owed);
	const owed = isOwed(ask.as) ? d.get(first).owes[at] : undefined;
	if (owed?.tn) for (const r of rolls) r.tn = owed.tn;
	const gear = owed?.gear ?? ask.gear;
	const m: CheckMatter = {
		kind: 'check',
		title: '',
		as: ask.as,
		rolls,
		...(against ? { against } : {}),
		...(foe ? { to: foe.id } : {}),
		...(ask.as === 'test' ? { effect: ask.effect } : {}),
		...(ask.as === 'support'
			? { for: ask.for, ...(ask.forTrait ? { forTrait: ask.forTrait } : {}) }
			: {}),
		...(gear ? { gear } : {}),
		...(ask.as === 'load' && ask.load ? { load: ask.load } : {}),
		...(owed ? { owed: at } : {}),
		...(ask.as === 'fear' ? { fear: fearOf(d.f, ask) } : {}),
		notes: []
	};
	scoreCheck(m);
	const names = list(ask.who.map((id) => d.get(id).name));
	m.title = `${names} ${CHECKS[ask.as]}${DONE_TO.includes(ask.as) ? ` ${foe!.name}` : ask.as === 'fear' && foe ? ` of ${foe.name}` : ''}`;
	if (ask.as === 'heal') {
		const n = foe!.state.wounds;
		if (n) m.notes.push(`Treating Wounds takes 10 minutes each: ${n * 10} here (SWADE p. 96).`);
		if ((['undead', 'construct'] as const).some((id) => has(d.sheet(foe!.id), id)))
			m.notes.push('Healing does nothing for it: see its abilities.');
	}
	if (ask.as === 'push' && d.sheet(foe!.id).size - d.sheet(first).size > 2)
		m.notes.push(
			`${foe!.name} is more than two Sizes larger, which is generally too big to Push (SWADE p. 104).`
		);
	if (ask.as === 'grip' || ask.as === 'fumble') {
		if (gear) m.title += ` of ${gearName(gear)}`;
		if (d.sheet(first).traits.some((t) => t.id === 'integrated-gear'))
			m.notes.push('Integrated Gear is built in, and cannot be dropped (SFC p. 116).');
	}
	d.say(`${m.title}: ${tellCheck(d, m)}.`);
	return m;
}

/** What has to be so before it can roll for this. */
function fits(d: Draft, ask: AskOf<'check'>, id: string): void {
	const c = d.get(id);
	const s = c.state;
	const x = d.sheet(id);
	const no = (text: string) => {
		throw new FightError(`${c.name} ${text}`);
	};
	if (s.dead) no('is dead.');
	switch (ask.as) {
		case 'unshake':
			if (!s.shaken) no('is not Shaken.');
			break;
		case 'unstun':
			if (!s.stunned) no('is not Stunned.');
			break;
		case 'bleeding':
			if (!s.bleedingOut) no('is not Bleeding Out.');
			break;
		case 'incapacitated':
			if (!s.incapacitated) no('is not Incapacitated.');
			break;
		case 'regenerate':
			if (!x.traits.some((t) => t.id.startsWith('regeneration-fast'))) no('does not regenerate.');
			if (!s.wounds && !s.incapacitated) no('has no Wounds.');
			break;
		case 'fear':
			if (has(x, 'fearless')) no('is Fearless.');
			break;
		case 'crush':
			if (!d.get(ask.to!).state.bound) no('must have its foe Bound first (SWADE p. 101).');
			break;
		case 'free':
			if (!s.bound && !s.entangled) no('is neither Entangled nor Bound.');
			break;
		case 'unjam':
			if (s.faults[ask.gear ?? ''] !== 'jammed') no('has no jam there to clear.');
			break;
		case 'load': {
			const g = c.profile.gear.guns.find((o) => o.key === ask.gear);
			if (ask.who.length > 1) no('loads its gun alone.');
			if (!g || !ask.load) return no('has no such gun to load.');
			const why = cannotLoad(s, g, ask.load);
			if (why) no(`cannot load that: ${why}`);
			break;
		}
		case 'patch':
			if (!c.gained[ask.gear ?? '']) no('has nothing there that this fight wore.');
			break;
		case 'footing':
		case 'grip':
		case 'fumble':
		case 'stumble': {
			if (ask.who.length > 1) no('makes that roll alone.');
			const owed = c.owes[owedAt(c, ask.as, ask.owed)];
			if (!owed) no('owes no such roll.');
			const key = owed?.gear ?? ask.gear;
			if (ask.as === 'grip' && !held(x, c).some((a) => a.gear === key))
				no('is not holding that: say what was in its hand.');
			break;
		}
		case 'push':
			if (ask.to === id) no('cannot Push itself.');
			break;
		case 'test':
			if (ask.trait === 'intimidation' && has(d.sheet(ask.to!), 'fearless'))
				no('cannot Intimidate the Fearless.');
			break;
		default:
	}
	if ([...DONE_TO, 'support', 'free', 'unjam', 'load', 'patch'].includes(ask.as)) ableToAct(c);
}

export function tellCheck(d: Draft, m: CheckMatter): string {
	const one = (r: Rolled) => {
		const plus = plusText(r.mods);
		return `${r.name} ${r.total} (${rollText(r.roll)}${plus ? `, ${plus}` : ''})${r.tn === 4 ? '' : ` against ${r.tn}`}`;
	};
	return m.rolls
		.map((r, i) => {
			const foe = m.as === 'cast' ? undefined : m.against?.[i];
			const result = r.roll.crit
				? 'a Critical Failure'
				: r.raises < 0
					? 'a failure'
					: `a success${raiseText(r.raises)}`;
			return `${m.rolls.length > 1 ? `${d.get(r.who[0]!).name}, ` : ''}${one(r)}${foe ? ` against ${d.get(foe.who[0]!).name}'s ${one(foe)}` : ''}, ${result}`;
		})
		.join('; ');
}

// ---- powers ------------------------------------------------------------------------------

function cast(d: Draft, ask: AskOf<'cast'>): Matter {
	const c = d.get(ask.by);
	ableToAct(c);
	const x = d.sheet(ask.by);
	const magic = x.caster;
	const power = magic?.powers.find((p) => p.id === ask.power);
	if (!magic || !power) throw new FightError(`${c.name} does not have that power.`);
	const cost = Math.max(0, ask.cost - ask.short);
	if (cost > c.state.powerPoints)
		throw new FightError(
			`${c.name} has ${c.state.powerPoints} Power Points. Say how many it is short by (SWADE p. 150).`
		);
	const place = magic.places[ask.place];
	const trait = magic.skill;
	const own = castMods(d.f, c, ask);
	const roll = rollTrait(magic.die, 1, c.profile.wildCard ? 6 : 0, d.roll, ask.typed?.[0]);
	const spent = { by: c.id, cost, spent: 0 };
	d.spendBoosts(c.id, trait);
	d.act(c.id, 1, ask.actions, ask.counted);
	const where = place?.modifier ? ` ${place.place}` : '';

	if (ask.damage) {
		if (!ask.at.length) throw new FightError('Say who is attacked.');
		const arm: Arm = {
			key: `power:${power.id}`,
			name: power.name,
			skill: 'arcane',
			die: magic.die,
			penalties: [],
			damage: ask.damage,
			strength: false,
			ap: ask.ap,
			rof: ask.at.length
		};
		const options = AttackOptions.parse(ask.light === undefined ? {} : { light: ask.light });
		const template = readDamage(ask.damage).template;
		const aim = ask.at.map((t): Shot => ({
			by: c.id,
			to: t.id,
			roll: 0,
			die: 0,
			tn: t.tn ?? 4,
			mods: active(
				[...own, ...targetMods(d.f, c, d.get(t.id), arm, options, t)],
				ask.flip,
				ask.extra
			),
			total: 0,
			raises: -1,
			...aimedAt(d, t)
		}));
		const m: AttackMatter = {
			kind: 'attack',
			title: `${c.name} cast ${power.name} at ${list(ask.at.map((t) => d.get(t.id).name))}${where}`,
			arm,
			// One roll is counted against every target.
			options: { ...options, sweep: true },
			rolls: [{ by: c.id, roll, tries: 1 }],
			shots: template ? [] : aim,
			...(template ? { area: { template, aim: aim[0]!, caught: false } } : {}),
			mishaps: [],
			cast: { ...spent, ...(ask.short ? { short: true } : {}) },
			notes: []
		};
		score(m);
		shorted(m);
		d.say(`${m.title}: ${tell(d, m)}.`);
		remarks(d, m);
		charge(d, m);
		return m;
	}

	const m: CheckMatter = {
		kind: 'check',
		title: `${c.name} cast ${power.name}${ask.on.length ? ` on ${list(ask.on.map((id) => d.get(id).name))}` : ''}${where}`,
		as: 'cast',
		rolls: [
			{
				who: [c.id],
				trait,
				name: traitName(x, trait),
				roll,
				mods: active(own, ask.flip, ask.extra),
				tn: 4,
				total: 0,
				raises: -1,
				tries: 1
			}
		],
		for: ask.on,
		...(ask.resist
			? {
					against: ask.on.map((id, i) =>
						makeRoll(
							d,
							[id],
							ask.resist!,
							active(resistMods(d.f, d.get(id), ask.resist!, trait), ask.flip, []),
							false,
							ask.typedAgainst?.[i]
						)
					)
				}
			: {}),
		cast: {
			...spent,
			...(ask.short ? { short: true } : {}),
			power: power.id,
			...(ask.save ? { save: true } : {}),
			condition: ask.condition ?? power.name,
			...(ask.turns ? { turns: ask.turns } : {})
		},
		notes: []
	};
	scoreCheck(m);
	shorted(m);
	d.say(`${m.title}: ${tellCheck(d, m)}.`);
	charge(d, m);
	return m;
}

/** What bears on an arcane skill roll whatever it is aimed at. */
export function castMods(
	f: Fight,
	c: Combatant,
	ask: Pick<AskOf<'cast'>, 'power' | 'place' | 'military' | 'short' | 'actions'> &
		Partial<Pick<AskOf<'cast'>, 'light' | 'at' | 'on'>>
) {
	const x = fighterOf(f, c);
	const magic = x.caster!;
	const others = f.combatants.filter((t) => t.id !== c.id && ask.on?.includes(t.id));
	const place = magic.places[ask.place];
	const on = (key: string, value: number, reason: string) =>
		value ? [{ key, value, reason, on: true }] : [];
	return [
		...selfMods(f, c, magic.skill, { actions: ask.actions }),
		...runMods(f, c),
		...on('unskilled', magic.untrained ? -2 : 0, 'unskilled'),
		...on('place', place?.modifier ?? 0, place?.place.toLowerCase() ?? ''),
		...on('military', ask.military ? magic.military : 0, 'a military system close by'),
		// Powers are used in the light there is, as attacks are (p. 102). A power that attacks counts it
		// against each target; one on the caster alone, or on nobody, needs no eyes unless the GM says so.
		...(ask.at?.length
			? []
			: lightMods(f, c, ask.light ?? f.light, {
					on: others.length > 0,
					at: others.find((t) => isCold(f, t)) ?? others[0]
				})),
		...on('short', -ask.short, 'short of Power Points'),
		...on(
			'house',
			ask.power === 'banish' && has(x, 'this-house-is-clean') ? 2 : 0,
			'This House Is Clean'
		),
		...on(
			'healer',
			(ask.power === 'healing' || ask.power === 'relief') && has(x, 'healer') ? 2 : 0,
			'Healer'
		)
	];
}

/** Cast without the Power Points, a failure is a Critical Failure (SWADE p. 150). */
function shorted(m: Matter): void {
	if (!m.cast?.short) return;
	const roll = m.rolls[0]!.roll;
	const failed =
		m.kind === 'check'
			? m.rolls[0]!.raises < 0
			: [...(m.area ? [m.area.aim] : []), ...m.shots].every((s) => s.total < 4);
	if (!failed || roll.crit) return;
	roll.crit = true;
	if (m.kind === 'attack') score(m);
	else scoreCheck(m);
}

/** A failure costs 1 Power Point, a success all of them; Channeling saves 1 on a raise. */
function charge(d: Draft, m: Matter): void {
	const paid = m.cast!;
	shorted(m);
	const c = d.get(paid.by);
	const best =
		m.kind === 'check'
			? m.rolls[0]!.total
			: Math.max(...[...(m.area ? [m.area.aim] : []), ...m.shots].map((s) => s.total));
	const crit = m.rolls[0]!.roll.crit;
	const saved = best >= 8 && has(d.sheet(c.id), 'channeling') ? 1 : 0;
	const due = crit || best < 4 ? Math.min(1, paid.cost) : Math.max(0, paid.cost - saved);
	if (due === paid.spent) return;
	d.patch(c.id, { powerPoints: Math.max(0, c.state.powerPoints + paid.spent - due) });
	d.say(`${c.name} spent ${due} Power ${due === 1 ? 'Point' : 'Points'}.`);
	paid.spent = due;
}
