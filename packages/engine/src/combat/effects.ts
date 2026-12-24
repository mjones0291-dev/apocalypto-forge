/** What a roll does once the GM accepts it (SWADE pp. 93–109, 124; Sections 7 and 9). */
import { cannotLoad, loadOnce, loadText } from './actions.ts';
import { backlash } from './mishap.ts';
import { contest, makeRoll, rollText, type Draft } from './draft.ts';
import { isAttribute, SKILLS, type Arm } from './fighter.ts';
import {
	AttackOptions,
	type CheckMatter,
	type Matter,
	type Rolled,
	type TableDice
} from './matter.ts';
import { attributeNow, active, fearTable, resistance, scaleOf, selfMods, wearOf } from './mods.ts';
import { owedAt } from './hands.ts';
import { POWERS } from './powers.ts';
import { bestOf, plusses, signed } from './roll.ts';
import { gearName, healedTo, UNTIL, type StatePatch } from './state.ts';
import { FightError, list } from './table.ts';

export function accept(d: Draft, m: CheckMatter, typed: TableDice): Matter {
	const told: string[] = [];
	const tell = (id: string, text: string) => told.push(`${d.get(id).name} ${text}`);
	const foe = m.to ? d.f.combatants.find((c) => c.id === m.to) : undefined;
	if (m.to && !foe) throw new FightError('Whom it was done to has left the fight.');

	for (const r of m.rolls)
		for (const id of r.who) {
			const c = d.get(id);
			const s = c.state;
			const ok = r.raises >= 0;
			const crit = r.roll.crit;
			switch (m.as) {
				case 'trait':
					break;
				case 'unshake':
					if (ok) d.patch(id, { shaken: false });
					tell(id, ok ? 'is no longer Shaken, and may act' : 'is still Shaken');
					break;
				case 'unstun':
					if (r.raises > 0) d.patch(id, { stunned: false });
					else if (ok) d.patch(id, { stunned: false, distracted: true, vulnerable: true });
					tell(
						id,
						r.raises > 0
							? 'is over it entirely'
							: ok
								? 'is no longer Stunned, but Distracted and Vulnerable'
								: 'is still Stunned'
					);
					break;
				case 'stun':
					if (!ok) d.patch(id, { stunned: true });
					tell(id, ok ? 'keeps on' : 'is Stunned and falls Prone');
					break;
				case 'bleeding':
					if (!ok) d.patch(id, { dead: true, incapacitated: true });
					else if (r.raises > 0) d.patch(id, { bleedingOut: false });
					tell(
						id,
						!ok
							? 'dies'
							: r.raises > 0
								? 'is stable, no longer Bleeding Out'
								: 'lives, and rolls again next turn'
					);
					break;
				case 'incapacitated':
					down(d, id, r, tell);
					break;
				case 'regenerate': {
					const n = Math.min(s.wounds, r.raises + 1, 2);
					if (ok)
						d.patch(id, { ...healedTo(s, s.wounds - n), incapacitated: false, bleedingOut: false });
					tell(id, ok ? `regenerates ${n} ${n === 1 ? 'Wound' : 'Wounds'}` : 'does not regenerate');
					break;
				}
				case 'fear':
					if (ok) tell(id, 'stands fast');
					else afraid(d, id, m.fear ?? 0, crit, typed, tell);
					break;
				case 'test':
					if (!ok) {
						tell(id, 'gets nowhere');
						break;
					}
					d.patch(foe!.id, {
						[m.effect ?? 'distracted']: true,
						...(r.raises > 0 ? { shaken: true } : {})
					});
					tell(
						foe!.id,
						`is ${m.effect === 'vulnerable' ? 'Vulnerable' : 'Distracted'}${r.raises > 0 ? ' and Shaken' : ''}`
					);
					break;
				case 'support':
					support(d, m, r, id, tell);
					break;
				case 'grapple': {
					if (!ok) {
						tell(id, 'gets no hold');
						break;
					}
					const now = d.get(foe!.id).state;
					const bound = r.raises > 0 || now.entangled || now.bound;
					d.patch(foe!.id, bound ? { bound: true, entangled: false } : { entangled: true });
					// Whoever holds a Bound foe is open to everyone else (SWADE p. 101).
					if (bound) d.patch(id, { vulnerable: true });
					tell(foe!.id, bound ? `is Bound, and ${c.name} is Vulnerable` : 'is Entangled');
					break;
				}
				case 'crush':
					if (ok) return crush(d, m, r, id);
					tell(id, 'does no harm');
					break;
				case 'free': {
					const steps = ok ? (r.raises > 0 ? 2 : 1) : 0;
					const out = s.bound ? steps === 2 : steps > 0;
					if (steps) d.patch(id, { bound: false, entangled: !out });
					tell(id, !steps ? 'is held fast' : out ? 'is free' : 'is Entangled, no longer Bound');
					break;
				}
				case 'push': {
					const to = foe!;
					if (!ok) {
						tell(to.id, 'stands its ground');
						break;
					}
					const bigger = scaleOf(d.sheet(id).size) > scaleOf(d.sheet(to.id).size);
					const far = (r.raises > 0 ? 2 : 1) * (bigger ? 2 : 1);
					const now = d.get(to.id);
					const down = now.state.prone || now.state.incapacitated || now.state.dead;
					// Whoever is Pushed keeps its feet with Athletics, or is Prone (SWADE p. 104).
					if (!down)
						d.set({
							id: to.id,
							owes: [...now.owes, { roll: 'footing', ...(r.raises > 0 ? { value: -2 } : {}) }]
						});
					tell(
						to.id,
						`is Pushed back up to ${far}″${down ? '' : ', and rolls Athletics or falls Prone'}`
					);
					break;
				}
				case 'footing':
					settle(d, id, m);
					if (!ok) d.patch(id, { prone: true });
					tell(id, ok ? 'stays on its feet' : 'falls Prone');
					break;
				case 'grip': {
					const key = m.gear!;
					settle(d, id, m);
					if (!ok) letGo(d, id, key, 'dropped');
					tell(id, `${ok ? 'keeps hold of' : 'drops'} ${gearName(key)}`);
					break;
				}
				case 'fumble':
					settle(d, id, m);
					if (ok) d.patch(id, { distracted: true });
					// The whole of it is out of reach, the butt of a rifle too.
					else letGo(d, id, m.gear!, 'dropped');
					tell(
						id,
						ok
							? `keeps hold of ${gearName(m.gear!)}, and is Distracted`
							: `drops ${gearName(m.gear!)}`
					);
					break;
				case 'stumble':
					settle(d, id, m);
					d.patch(id, ok ? { vulnerable: true } : { prone: true });
					tell(id, ok ? 'stays standing, and is Vulnerable' : 'falls Prone');
					break;
				case 'heal':
					heal(d, r, id, foe!.id, tell);
					break;
				case 'unjam': {
					const key = m.gear!;
					if (ok) d.patch(id, { faults: { [key]: null } });
					else if (crit) {
						const gear = key.split('|')[0]!;
						const wear = Math.min(10, wearOf(c, gear) + 1);
						d.patch(id, { faults: { [key]: 'stuck' }, wear: { [gear]: wear } });
					}
					tell(
						id,
						ok
							? 'clears the jam'
							: crit
								? 'jams it fast: a point of Wear, and it needs a Repair roll'
								: 'does not clear the jam'
					);
					break;
				}
				case 'load': {
					// A failure leaves it as it was, and the action is gone (SWADE p. 105).
					const g = c.profile.gear.guns.find((o) => o.key === m.gear);
					if (!ok || !g || !m.load || cannotLoad(s, g, m.load)) {
						tell(id, 'gets nowhere with it');
						break;
					}
					const { patch, loading, left } = loadOnce(c, g, m.load);
					d.set({ id, patch, loading });
					tell(id, loadText(g, m.load, left));
					break;
				}
				case 'patch': {
					const key = m.gear!;
					if (ok) {
						d.patch(id, { wear: { [key]: Math.max(0, wearOf(c, key) - 1) } });
						const left = (c.gained[key] ?? 0) - 1;
						d.set({ id, gained: { ...c.gained, [key]: Math.max(0, left) } });
					}
					tell(id, ok ? `takes a point of Wear off ${key.replace(/^worn:/, '')}` : 'mends nothing');
					break;
				}
				case 'cast':
					cast(d, m, r, tell);
					break;
			}
		}
	m.done = told.length ? `${told.join('; ')}.` : 'Noted.';
	d.say(m.done);
	return m;
}

type Tell = (id: string, text: string) => void;

/** The roll it owed has been made. */
function settle(d: Draft, id: string, m: CheckMatter) {
	d.set({ id, owes: d.get(id).owes.filter((_, i) => i !== m.owed) });
}
/** Out of its hands, dropped or broken: there is nothing left to roll for about that one. */
export function letGo(d: Draft, id: string, key: string, how: 'dropped' | 'broken') {
	d.patch(id, { faults: { [key]: how } });
	const { owes } = d.get(id);
	const left = owes.filter((o) => o.gear !== key);
	if (left.length !== owes.length) d.set({ id, owes: left });
}

/** Brought down: whether it lives, and how long the injury lasts (SWADE p. 95). */
function down(d: Draft, id: string, r: Rolled, tell: Tell) {
	const c = d.get(id);
	const at = owedAt(c, 'incapacitated');
	const owed = c.owes[at];
	const rest = c.owes.filter((_, i) => i !== at);
	const until = r.raises > 0 ? UNTIL.day : r.raises === 0 ? UNTIL.healed : UNTIL.ever;
	const mark = (list: { name: string; turns?: number }[]) => {
		const i = owed?.injury ? list.map((x) => x.name).lastIndexOf(owed.injury) : -1;
		return i < 0 ? list : list.map((x, k) => (k === i ? { ...x, name: x.name + until } : x));
	};
	d.set({
		id,
		owes: rest,
		patch: r.roll.crit
			? { dead: true }
			: { injuries: mark(c.state.injuries), ...(r.raises < 0 ? { bleedingOut: true } : {}) }
	});
	const injury = owed?.injury ? `; ${owed.injury}${until}` : '';
	tell(id, r.roll.crit ? 'dies' : r.raises < 0 ? `is Bleeding Out${injury}` : `will live${injury}`);
}

/** A failed Fear check (SWADE p. 124). */
function afraid(d: Draft, id: string, fear: number, crit: boolean, typed: TableDice, tell: Tell) {
	const c = d.get(id);
	const add = (name: string, patch: StatePatch = {}, turns?: number) =>
		d.patch(id, {
			...patch,
			conditions: [...c.state.conditions, { name, ...(turns ? { turns } : {}) }].slice(-30)
		});
	if (!c.profile.wildCard) {
		add('Panicked', { shaken: true });
		return tell(id, 'is Panicked: runs from it, and is Shaken');
	}
	const plus = Math.max(0, -fear) + (crit ? 2 : 0) + fearTable(d.f, c);
	const die = typed.table ?? d.roll(20);
	const n = die + plus;
	const say = (text: string) =>
		tell(id, `rolls ${n} on the Fear Table (${die}${plus ? signed(plus) : ''}): ${text}`);
	if (n <= 3) {
		add('Adrenaline: +2 to Trait and damage rolls', {}, 1);
		return say('Adrenaline Surge, as if with a Joker');
	}
	if (n <= 6) return (d.patch(id, { distracted: true }), say('Distracted'));
	if (n <= 9) return (d.patch(id, { vulnerable: true }), say('Vulnerable'));
	if (n <= 12) return (d.patch(id, { shaken: true }), say('Shaken'));
	if (n === 13) {
		add('Mark of Fear', { stunned: true });
		return say('the Mark of Fear, and Stunned');
	}
	if (n <= 15 && !c.profile.hesitant) {
		add('Frightened: Hesitant for the rest of the fight');
		return say('Frightened, and Hesitant for the rest of the fight');
	}
	if (n <= 17) {
		add('Panicked', { shaken: true });
		return say('Panicked: runs from it, and is Shaken');
	}
	if (n <= 19) return (add('Minor Phobia'), say('a Minor Phobia'));
	if (n <= 21) return (add('Major Phobia'), say('a Major Phobia'));
	const mods = [
		...active(selfMods(d.f, c, 'vigor'), [], []),
		{ value: -2, reason: 'Heart Attack' }
	];
	const r = makeRoll(d, [id], 'vigor', mods, false, typed.second);
	const total = bestOf(r.roll) + plusses(mods);
	const text = `a Heart Attack; Vigor ${total} (${rollText(r.roll)})`;
	if (total >= 4 && !r.roll.crit) {
		d.patch(id, { stunned: true });
		return say(`${text}, and is Stunned`);
	}
	const rounds = d.roll(6) + d.roll(6);
	add('Heart Attack: dies unless a Healing roll at −4 saves it', { incapacitated: true }, rounds);
	return say(`${text}, Incapacitated, and dies in ${rounds} rounds without a Healing roll at −4`);
}

const SUPPORT_MAX = 4;
function support(d: Draft, m: CheckMatter, r: Rolled, by: string, tell: Tell) {
	const value = r.roll.crit ? -2 : r.raises < 0 ? 0 : r.raises > 0 ? 2 : 1;
	if (!value) return tell(by, 'is no help');
	const helped = (m.for ?? []).filter((id) => d.f.combatants.some((c) => c.id === id));
	for (const id of helped) {
		const c = d.get(id);
		const trait = m.forTrait;
		// All the help on one roll comes to +4 at most (SWADE p. 106).
		const have = plusses(c.boosts.filter((b) => b.value > 0 && (!b.trait || b.trait === trait)));
		const n = value > 0 ? Math.min(value, SUPPORT_MAX - have) : value;
		if (n)
			d.set({
				id,
				boosts: [
					...c.boosts,
					{ value: n, reason: `Support from ${d.get(by).name}`, ...(trait ? { trait } : {}) }
				]
			});
	}
	const names = helped.length ? list(helped.map((id) => d.get(id).name)) : 'whoever it helps';
	const on = m.forTrait
		? ` ${isAttribute(m.forTrait) ? m.forTrait : (SKILLS[m.forTrait]?.name ?? m.forTrait)}`
		: '';
	tell(by, `gives ${names} ${signed(value)} on the next${on} roll`);
}

function heal(d: Draft, r: Rolled, by: string, to: string, tell: Tell) {
	const s = d.get(to).state;
	if (r.roll.crit) {
		d.patch(to, { wounds: s.wounds + 1 });
		return tell(to, 'is made worse: 1 more Wound');
	}
	if (r.raises < 0) return tell(by, 'does no good');
	if (s.bleedingOut) {
		d.patch(to, { bleedingOut: false });
		return tell(to, 'is stable, no longer Bleeding Out');
	}
	const n = Math.min(s.wounds, r.raises > 0 ? 2 : 1);
	d.patch(to, {
		...healedTo(s, s.wounds - n),
		// Healing even one brings it round (SWADE p. 96).
		...(n ? { incapacitated: false } : {})
	});
	tell(to, n ? `loses ${n} ${n === 1 ? 'Wound' : 'Wounds'}` : 'has no Wounds to treat');
}

/** Squeezing a Bound foe does Strength damage, which is rolled like any other. */
function crush(d: Draft, m: CheckMatter, r: Rolled, id: string): Matter {
	const x = d.sheet(id);
	const t = attributeNow(x, d.get(id).state, 'strength');
	const arm: Arm = {
		key: 'Crush|',
		name: 'a crushing hold',
		skill: 'fighting',
		die: t,
		penalties: [],
		damage: `d${t.die}${t.bonus ? `+${t.bonus}` : ''}`,
		strength: true,
		ap: 0,
		rof: 1,
		natural: true
	};
	d.say(`${m.title}: roll the damage.`);
	return {
		kind: 'attack',
		title: m.title,
		arm,
		options: AttackOptions.parse({}),
		rolls: [{ by: id, roll: r.roll, tries: r.tries }],
		shots: [
			{
				by: id,
				to: m.to!,
				roll: 0,
				die: 0,
				tn: r.tn,
				mods: r.mods,
				total: r.total,
				raises: Math.min(1, r.raises)
			}
		],
		mishaps: [],
		notes: []
	};
}

/** What a power that is not an attack does, or a condition with its name for the GM to read. */
function cast(d: Draft, m: CheckMatter, r: Rolled, tell: Tell) {
	const by = r.who[0]!;
	if (r.roll.crit) return backlash(d, by);
	if (r.raises < 0) return tell(by, 'fails to cast it');
	const { condition = 'a power', turns, power = '', save } = m.cast!;
	if (!m.for?.length) return tell(by, `casts it${r.raises > 0 ? ' with a raise' : ''}`);
	const effect = POWERS[power]?.effect;
	m.for.forEach((id, i) => {
		const foe = m.against?.[i];
		const c = d.get(id);
		// Arcane Resistance hinders even an ally's power (p. 47).
		const against = plusses(resistance(d.sheet(id)));
		const mine = { ...r, total: r.total + against };
		const raises = contest(mine, save ? undefined : foe);
		const withRaise = raises > 0;
		const saved = save && foe && !foe.roll.crit && foe.total - (withRaise ? 2 : 0) >= 4;
		if (raises < 0 || saved)
			return tell(id, foe ? `resists it with ${foe.total}` : 'is not touched by it');
		if (effect) {
			const { patch, text } = effect(c.state, withRaise);
			d.patch(id, patch);
			return tell(id, text);
		}
		const name = `${condition}${withRaise ? ' (raise)' : ''}`;
		d.patch(id, {
			conditions: [...c.state.conditions, { name, ...(turns ? { turns } : {}) }].slice(-30)
		});
		tell(id, `is under ${name}${turns ? ` for ${turns} turns` : ''}`);
	});
}
