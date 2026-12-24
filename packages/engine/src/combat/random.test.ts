/** Any fight at all, attacks and rolls included: replayed and undone, and never out of bounds. */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../evaluate.ts';
import { Chance } from '../random.ts';
import { testData, testVeterans } from '../test-data.ts';
import type { CharacterDoc } from '../character.ts';
import { DECK } from './cards.ts';
import { held } from './hands.ts';
import { AUTOMATED, fighter, isAutomated, SKILLS } from './fighter.ts';
import { apply, plan, replay, type Ask, type Chances, type Joiner, type Step } from './fight.ts';
import {
	CALLED,
	PURPOSES,
	RANGES,
	readRollAsk,
	unsettled,
	type Purpose,
	type RollInput
} from './matter.ts';
import { linkedTo } from './mods.ts';
import { loadedIn, playProfile } from './state.ts';
import { emptyFight, FightError, fighterOf, REVEALS, type Combatant, type Fight } from './table.ts';
import { blankMap, fits, paintMap, type Paint } from './map.ts';
import { playerAsk, PlayerRequest } from './player.ts';
import { playerView, replayWatched, watch, type Watched } from './watch.ts';

const { rules, profiles } = testData();
const veterans = testVeterans();
const joiner = (doc: CharacterDoc, more: Partial<Joiner> = {}): Joiner => {
	const ev = evaluate(doc, rules);
	const profile = playProfile(doc, ev, rules);
	return {
		characterId: profile.name,
		version: 1,
		profile,
		fighter: fighter(doc, ev, rules),
		side: profile.kind === 'pc' ? 'heroes' : 'foes',
		count: 1,
		keep: false,
		...more
	};
};
const pc = (name: string) => joiner(veterans.find((v) => v.name.includes(name))!);
const creature = (id: string, more: Partial<Joiner> = {}) =>
	joiner(profiles.find((p) => p.id === id)!.doc, more);

/** What it might roll for, as it stands. */
function needs(f: Fight, o: Combatant): Exclude<Purpose, 'cast'>[] {
	const s = o.state;
	if (s.dead) return [];
	return [
		...(s.shaken ? (['unshake'] as const) : []),
		...(s.stunned ? (['unstun'] as const) : []),
		...(s.bleedingOut ? (['bleeding'] as const) : []),
		...new Set(o.owes.map((x) => x.roll)),
		// Few live to make this one, so it is made as soon as it can be.
		...(o.owes.some((x) => x.roll === 'incapacitated')
			? Array.from({ length: 6 }, () => 'incapacitated' as const)
			: []),
		// These follow only the rarest mishaps.
		...o.owes.flatMap(({ roll: r }) =>
			r === 'stumble' || r === 'grip' || r === 'fumble' ? Array.from({ length: 8 }, () => r) : []
		),
		...(s.bound || s.entangled ? (['free'] as const) : []),
		...(s.bound ? (['crush'] as const) : []),
		...(s.wounds && fighterOf(f, o).traits.some((t) => t.id.startsWith('regeneration'))
			? (['regenerate'] as const)
			: []),
		...(Object.values(s.faults).includes('jammed') ? (['unjam'] as const) : []),
		...(Object.values(o.gained).some(Boolean) ? (['patch'] as const) : [])
	];
}
const holder = (f: Fight, or: Combatant) => f.combatants.find((o) => o.state.bound) ?? or;

/** What the GM would most likely do next with what is on the table. */
function usual(f: Fight): RollInput | undefined {
	const m = f.matter;
	if (!m || !unsettled(m)) return undefined;
	if (m.kind === 'check') return { type: 'accept' };
	if (m.mishaps[0]) return { type: 'mishap', by: m.mishaps[0] };
	const live = m.shots.flatMap((s, i) => (s.done || s.raises < 0 ? [] : [i]));
	const ready = live.filter((i) => m.shots[i]!.damage);
	if (ready.length) return { type: 'take', shots: ready };
	if (live.length) return { type: 'damage', shots: live };
	return { type: 'catch', who: f.combatants.slice(0, 3).map((x) => x.id) };
}

function rolls(c: Chance, f: Fight): Ask {
	const who = c.pick(f.combatants);
	const foe = c.pick(f.combatants);
	const some = (n: number) =>
		c.order(f.combatants.map((x) => [x.id, 1] as const)).slice(0, c.between(1, n));
	const payer = (x: Combatant) => c.pick([x.id, x.id, 'pool', 'free']);
	const yes = (p: number) => c.next() < p;
	const m = f.matter;
	const next = usual(f);
	// The ends of the Critical Failure table are rare, and a roll follows from them.
	if (next?.type === 'mishap' && yes(0.9))
		return readRollAsk({ ...next, typed: { table: c.pick([11, 12]) } })!;
	if (next && yes(0.6)) return readRollAsk(next)!;
	const input = c.pick<() => RollInput>(
		m && yes(unsettled(m) ? 0.95 : 0.1)
			? m.kind === 'attack'
				? [
						() => {
							const hits = m.shots.flatMap((s, i) =>
								s.damage || s.done || s.raises < 0 ? [] : [i]
							);
							return {
								type: 'damage',
								shots: hits.length ? hits : [0],
								behind: yes(0.2),
								...(yes(0.1) ? { armor: c.between(0, 8) } : {}),
								flip: yes(0.1) ? ['doubled', 'halved', 'vital'] : []
							};
						},
						() => ({
							type: 'take',
							shots: m.shots.flatMap((s, i) => (s.damage && !s.done ? [i] : [])).slice(0, 5)
						}),
						() => ({
							type: 'soak',
							shot: c.between(0, Math.max(0, m.shots.length - 1)),
							paidBy: payer(who)
						}),
						() => ({ type: 'waive', shots: [c.between(0, Math.max(0, m.shots.length - 1))] }),
						() => ({ type: 'catch', who: some(5), evade: yes(0.5) }),
						() => ({ type: 'mishap', by: m.mishaps[0] ?? who.id }),
						() => ({ type: 'mishap', by: m.mishaps[0] ?? who.id }),
						() => ({ type: 'reroll', roll: 0, paidBy: payer(who) }),
						() => ({
							type: 'redamage',
							shot: c.between(0, Math.max(0, m.shots.length - 1)),
							paidBy: payer(who)
						}),
						() => ({ type: 'conviction', ...(yes(0.5) ? { roll: 0 } : { shot: 0 }) }),
						() => ({ type: 'swap', shot: 0, to: foe.id }),
						() => ({ type: 'close' })
					]
				: [
						() => ({ type: 'accept' }),
						() => ({ type: 'accept' }),
						() => ({
							type: 'reroll',
							roll: 0,
							paidBy: payer(who),
							against: Boolean(m.against) && yes(0.4)
						}),
						() => ({ type: 'conviction', roll: 0 })
					]
			: [
					...[1, 2, 3, 4].map(() => (): RollInput => {
						const x = fighterOf(f, who);
						const arm = c.pick(x.arms);
						const by = yes(0.2)
							? f.combatants.filter((o) => o.characterId === who.characterId).map((o) => o.id)
							: [who.id];
						const rof = yes(0.4) ? c.between(1, arm.rof) : 1;
						return {
							type: 'attack',
							by,
							arm: arm.key,
							at: [
								{
									id: foe.id,
									dice: arm.skill === 'fighting' ? 1 : rof,
									range: c.pick(RANGES),
									cover: c.pick([0, 0, -2, -4]),
									...(yes(0.4) ? { called: c.pick([...CALLED, 'hand', 'weapon', 'weapon']) } : {}),
									item: held(fighterOf(f, foe), foe)[0]?.gear ?? 'M4',
									drop: yes(0.1)
								}
							],
							options: {
								rof,
								suppress: yes(0.1),
								burst: yes(0.1),
								wild: arm.skill === 'fighting' && yes(0.3),
								frenzy: yes(0.1),
								sweep: yes(0.05),
								aim: yes(0.2),
								...(yes(0.5) ? {} : { light: c.pick([0, 0, -2, -4, -6]) }),
								actions: c.between(1, 3),
								gang: c.between(0, 5)
							}
						};
					}),
					...[1, 2, 3].map(() => (): RollInput => {
						// Mostly what somebody in the fight is in need of just now.
						const wants = f.combatants.flatMap((o) => needs(f, o).map((p) => [o, p] as const));
						const [someone, need] = wants.length && yes(0.8) ? c.pick(wants) : [who, undefined];
						const as = need ?? c.pick(PURPOSES.filter((p) => p !== 'cast'));
						if (as === 'load') {
							// Somebody with a gun that is not full, if there is one.
							const open = f.combatants.flatMap((o) =>
								o.state.incapacitated || o.state.dead
									? []
									: o.profile.gear.guns
											.filter((g) => loadedIn(o.state, g).loaded < g.capacity)
											.map((g) => [o, g] as const)
							);
							const [m, g] = open.length ? c.pick(open) : [who, undefined];
							const load = { do: 'reload' as const, kind: g?.ammo ?? 'none' };
							return { type: 'check', who: [m.id], as, gear: g?.key ?? 'none', load };
						}
						const gear = as === 'unjam' ? someone.state.faults : someone.gained;
						return {
							type: 'check',
							who: !need && yes(0.2) ? some(4) : [someone.id],
							as,
							group: !need && yes(0.2),
							trait:
								as === 'push'
									? c.pick(['strength', 'athletics'])
									: c.pick([...Object.keys(SKILLS), 'spirit', 'strength']),
							ran: yes(0.3),
							...(yes(0.8) ? { to: as === 'crush' ? holder(f, foe).id : foe.id } : {}),
							for: some(3),
							...(yes(0.5) ? { forTrait: 'shooting' } : {}),
							gear:
								(as === 'grip' ? held(fighterOf(f, someone), someone)[0]?.gear : undefined) ??
								Object.keys(gear).at(-1) ??
								'M4'
						};
					}),
					() => {
						const mage = f.combatants.find((o) => fighterOf(f, o).caster) ?? who;
						return {
							type: 'cast',
							by: mage.id,
							power: c.pick(fighterOf(f, mage).caster?.powers.map((p) => p.id) ?? ['none']),
							cost: c.between(1, 6),
							short: yes(0.2) ? c.between(1, 4) : 0,
							...(yes(0.5)
								? { at: [{ id: foe.id }], damage: c.pick(['2d6', '3d6', '2d6 MBT']) }
								: { on: some(3), ...(yes(0.5) ? { resist: 'spirit', turns: 5 } : {}) })
						};
					},
					() => ({
						type: 'check',
						who: [who.id],
						as: 'push',
						to: foe.id
					}),
					() => ({
						type: 'finish',
						by: who.id,
						to: (f.combatants.find((o) => o.state.incapacitated && !o.state.dead) ?? foe).id,
						arm: c.pick(fighterOf(f, who).arms).key
					}),
					() => ({
						type: 'forgo',
						id: (f.combatants.find((o) => o.owes.length) ?? who).id,
						owed: 0
					}),
					() => ({ type: 'posture', id: who.id, posture: c.pick(['aim', 'defend']) }),
					() => ({ type: 'unshake', id: who.id, paidBy: payer(who) })
				]
	)();
	return readRollAsk(input) ?? { type: 'pool', n: 3 };
}

const given = (j: Joiner, id: string): Joiner => ({
	...j,
	fighter: { ...j.fighter!, traits: [...j.fighter!.traits, { id, name: id, at: [] }] }
});

/** What the GM does about who sees what, and names and notes no player may read. */
function watching(c: Chance, f: Fight): Ask {
	const who = c.pick(f.combatants);
	return c.pick<() => Ask>([
		() => ({
			type: 'show',
			who: [{ ids: [who.id], ...(c.next() < 0.5 ? { name: 'Stranger' } : {}) }]
		}),
		() => ({ type: 'hide', ids: [who.id] }),
		() => ({ type: 'known', id: who.id, name: 'Drifter' }),
		() => ({ type: 'reveal', ids: [who.id], what: REVEALS.filter(() => c.next() < 0.5) }),
		() => ({ type: 'share', on: !f.shared }),
		() => ({ type: 'light', light: c.pick([0, -2, -4, -6]) }),
		...(f.map
			? [
					() => ({ type: 'mapseen' as const, on: !f.mapShown }),
					...[1, 2, 3].map(() => (): Ask => ({
						type: 'paint',
						runs: [[c.between(0, 11), c.between(0, 7), c.between(1, 12)]],
						paint: c.pick<Paint>([
							{ hidden: true },
							{ secret: true, cover: -4, hardness: 9 },
							{ note: 'GMTEXT here' },
							{ hazard: 'GMTEXT mines', secret: true },
							{ difficult: true, height: 2 },
							{ clear: true }
						])
					})),
					...[1, 2, 3].map(() => (): Ask => ({
						type: 'place',
						ids: c.next() < 0.7 ? [who.id] : f.combatants.map((x) => x.id),
						at: { x: c.between(0, 12), y: c.between(0, 7) }
					})),
					() => ({ type: 'unplace' as const, ids: [who.id] })
				]
			: []),
		() =>
			c.next() < 0.1
				? { type: 'map', map: null }
				: {
						type: 'map',
						map: paintMap(blankMap(12, 8, 'GMNAME map'), [[2, 2, 3]], { hidden: true })
					},
		() => ({ type: 'cold', ids: [who.id], cold: c.next() < 0.5 }),
		() => ({ type: 'rename', id: who.id, name: `GMNAME ${who.id}` }),
		() => ({
			type: 'change',
			id: who.id,
			patch: { conditions: [{ name: `GMTEXT ${who.id}` }] }
		})
	])();
}

/** Something a player tries with their own character; a refusal must not have the GM's words in it. */
function playing(c: Chance, watched: Watched) {
	const f = watched.fight;
	const pcs = f.combatants.filter((x) => x.profile.kind === 'pc');
	if (!pcs.length) return undefined;
	const who = c.pick(pcs);
	const gun = c.pick(who.profile.gear.guns)?.key ?? 'none';
	const seen = playerView(watched, new Set([who.characterId]));
	const mine = seen.mine.find((m) => m.id === who.id)!;
	const others = seen.turns.flatMap((t) => t.who).filter((o) => o.id !== who.id);
	const near = others.length ? c.pick(others) : who;
	const to = c.next() < 0.95 ? near.id : c.pick(f.combatants).id;
	const power = mine.caster?.powers.length ? c.pick(mine.caster.powers) : undefined;
	const arm = mine.arms.length ? c.pick(mine.arms) : undefined;
	const shoot = (): PlayerRequest => ({
		do: 'attack',
		arm: arm?.key ?? 'none',
		at: [{ id: c.next() < 0.95 ? near.id : c.pick(f.combatants).id, range: c.pick(RANGES) }],
		options: {
			...(c.next() < 0.2 ? { suppress: true } : {}),
			...(c.next() < 0.1 ? { free: c.pick(['first-strike', 'counterattack']) } : {})
		}
	});
	const what = c.pick<PlayerRequest>([
		// What is waiting to be done about an attack is mostly done.
		...(mine.attack
			? Array.from({ length: 16 }, () =>
					c.pick<PlayerRequest>([{ do: 'damage' }, { do: 'redamage', hit: 0 }, { do: 'reroll' }])
				)
			: []),
		...(mine.roll
			? Array.from({ length: 10 }, () =>
					c.pick<PlayerRequest>([{ do: 'settle' }, { do: 'reroll' }])
				)
			: []),
		...mine.tries.flatMap(({ as, gear }) =>
			Array.from(
				{ length: 3 },
				() => ({ do: 'try', as, ...(gear ? { gear } : {}) }) as PlayerRequest
			)
		),
		...(mine.hold ? Array.from({ length: 8 }, (): PlayerRequest => ({ do: 'go' })) : []),
		...(power
			? Array.from({ length: 3 }, (): PlayerRequest => ({
					do: 'cast',
					power: power.id,
					cost: c.between(1, 6),
					on: c.next() < 0.9 ? [near.id] : [],
					place: c.between(0, 1)
				}))
			: []),
		{ do: 'test', to, trait: c.pick(['taunt', 'intimidation']), effect: 'distracted' },
		{ do: 'support', to, trait: 'shooting', with: 'battle' },
		{ do: 'grapple', to },
		{ do: 'push', to, trait: 'strength' },
		{ do: 'heal', to },
		{ do: 'hold' },
		{ do: 'hold' },
		{ do: 'posture', how: c.pick(['defend', 'aim']) },
		shoot(),
		shoot(),
		shoot(),
		{ do: 'move', how: c.pick(['no', 'moved', 'ran', 'ran']) },
		{ do: 'reload', gun },
		{ do: 'swap', gun, mag: c.between(0, 2) },
		{ do: 'fill', gun, mag: c.between(0, 2) },
		{ do: 'benny', on: c.pick(['shaken', 'power', 'card']) },
		{ do: 'benny', on: 'story', why: 'luck' },
		{ do: 'declare', n: c.between(1, 3) },
		{ do: 'act', on: c.pick(['draw', 'other']) },
		{ do: 'end' },
		{ do: 'end' },
		...Array.from({ length: mine.hits.length ? 12 : 1 }, (): PlayerRequest => ({
			do: 'soak',
			hit: 0
		})),
		...Array.from({ length: mine.owed.length ? 12 : 1 }, (): PlayerRequest => ({
			do: 'roll',
			owed: 0
		})),
		{ do: 'reroll' },
		{ do: 'settle' }
	]);
	return {
		what: what.do,
		ask: () => {
			try {
				return playerAsk(watched, new Set([who.characterId]), who.id, PlayerRequest.parse(what));
			} catch (err) {
				if (err instanceof Error && /GMNAME|GMTEXT/.test(err.message))
					throw new Error(`a player is told ${err.message}`, { cause: err });
				throw err;
			}
		}
	};
}

function ask(c: Chance, f: Fight): Ask {
	const who = c.pick(f.combatants);
	const unit = c.pick(f.units).id;
	return c.pick<() => Ask>([
		...Array.from({ length: 16 }, () => () => rolls(c, f)),
		() => ({ type: 'deal' }),
		() => ({ type: 'next' }),
		() => ({ type: 'next' }),
		() => ({ type: 'next' }),
		() => ({ type: 'hold', unit }),
		() => ({ type: 'go', unit }),
		() => ({ type: 'card', unit, paidBy: who.id }),
		() => ({ type: 'forewarn', by: f.combatants[0]!.id, unit }),
		() => ({ type: 'pool', n: c.between(1, 5) }),
		() => ({ type: 'actions', id: who.id, of: c.between(1, 3), used: c.pick([1, -1]) }),
		() => ({
			type: 'change',
			id: who.id,
			patch: {
				conviction: 1,
				stunned: true,
				faults: { [fighterOf(f, who).arms.find((a) => a.gun)?.gun ?? 'M4']: 'jammed' }
			}
		}),
		() => ({
			type: 'change',
			id: who.id,
			patch: { wounds: 0, incapacitated: false, bennies: 3, faults: {} }
		}),
		() => ({
			type: 'change',
			id: who.id,
			patch: {
				wounds: 1,
				bound: c.next() < 0.3,
				...(who.profile.wildCard ? { bleedingOut: c.next() < 0.5 } : {})
			}
		}),
		() => (c.next() < 0.3 ? { type: 'leave', ids: [who.id] } : { type: 'deal' })
	])();
}

/** What must be true of anyone in any fight, whatever has been rolled. */
function problems(f: Fight): string[] {
	const out: string[] = [];
	const must = (ok: boolean, what: string) => {
		if (!ok) out.push(what);
	};
	must(f.pool >= 0, 'pool below zero');
	for (const { name, state: s, profile: p, boosts, gained, acts, loading } of f.combatants) {
		must(!acts || (acts.spent >= 0 && acts.of >= 1 && acts.of <= 4), `${name}: actions`);
		must(
			Object.values(loading ?? {}).every((l) => l.n > 0),
			`${name}: loading`
		);
		must(s.bennies >= 0, `${name}: Bennies below zero`);
		must(s.conviction >= 0, `${name}: Conviction below zero`);
		must(s.wounds >= 0 && s.wounds <= p.maxWounds, `${name}: Wounds`);
		must(!Object.keys(s.faults).includes('undefined'), `${name}: a weapon that is none`);
		must(s.fatigue >= 0 && s.fatigue <= 3, `${name}: Fatigue`);
		must(s.powerPoints >= 0 && s.powerPoints <= p.powerPoints, `${name}: Power Points`);
		must(
			Object.values(s.guns).every((g) => g.loaded >= 0),
			`${name}: rounds below zero`
		);
		must(
			Object.values(s.wear).every((n) => n >= 0 && n <= 10),
			`${name}: Wear`
		);
		must(
			Object.values(gained).every((n) => n >= 0),
			`${name}: Wear gained`
		);
		must(
			boosts.filter((b) => b.trait === 'shooting').reduce((n, b) => n + b.value, 0) <= 4,
			'Support'
		);
	}
	for (const c of f.combatants)
		must(!c.at || Boolean(f.map && fits(f.map, c.at)), `${c.name}: off the map`);
	const m = f.matter;
	if (m) {
		const numbers =
			m.kind === 'attack'
				? m.shots.flatMap((s) => [
						s.total,
						s.tn,
						...(s.damage ? [s.damage.total, s.damage.toughness] : [])
					])
				: [...m.rolls, ...(m.against ?? [])].map((r) => r.total);
		must(numbers.every(Number.isFinite), 'a total that is no number');
	}
	return out;
}

/** What a player with this character is sent that is the GM's to keep. */
function leaks(watched: Watched, own: string): string[] {
	const f = watched.fight;
	const view = playerView(watched, new Set([own]));
	const { mine, party, ...rest } = view;
	const sent = JSON.stringify(rest);
	const all = JSON.stringify(view);
	const out = ['GMNAME', 'GMTEXT'].filter((x) => sent.includes(x));
	if (mine.some((m) => m.characterId !== own)) out.push("another's character in full");
	if (
		party.some(
			(m) => !f.combatants.some((c) => c.id === m.id && c.shown && c.profile.kind === 'pc')
		)
	)
		out.push('somebody not of the party in full');
	const open = f.combatants.filter((c) => c.shown || c.characterId === own);
	for (const c of f.combatants) {
		if (c.characterId === own) continue;
		if (!open.includes(c) && all.includes(`"${c.id}"`)) out.push(`hidden ${c.name}`);
		if (c.profile.kind !== 'pc' && all.includes(c.profile.name)) out.push(c.profile.name);
	}
	if (view.map && !f.mapShown) out.push('the map');
	for (const t of view.map?.tokens ?? [])
		if (!view.turns.some((u) => u.who.some((c) => c.id === t.id))) out.push('a token of nobody');
	for (const u of f.units) {
		if (open.some((c) => c.unit === u.id)) continue;
		if (all.includes(`"${u.id}"`)) out.push(`the turn of ${u.name}`);
		if (u.card && view.turns.some((t) => t.card === u.card)) out.push(`the card of ${u.name}`);
	}
	if (view.turns.filter((t) => t.now).length > 1) out.push('two turns at once');
	// A foe's weapon is never named, though a player's own may be of the same make.
	const told = JSON.stringify(view.deeds);
	if (/undefined|null|NaN/.test(told)) out.push(`an account that makes no sense: ${told}`);
	if (view.deeds.some((d) => !d.to.length)) out.push('something done to nobody');
	return out;
}

/** All of it, for good; what is frozen already is so all the way down. */
function frozen<T>(x: T): T {
	if (typeof x !== 'object' || x === null || Object.isFrozen(x)) return x;
	Object.freeze(x);
	Object.values(x).forEach(frozen);
	return x;
}

describe('any fight at all, with everything rolled', () => {
	const cast = [
		// Nobody in the campaign's data has these two, so they are given here.
		given(pc('Don'), 'forewarning'),
		pc('Waylon'),
		pc('Anathema'),
		pc('Sven'),
		creature('covenant-sergeant'),
		creature('covenant-regular', { count: 4 }),
		given(creature('werewolf', { side: 'others' }), 'regeneration-fast')
	];
	it('replays and undoes exactly, and never breaks the count of anything', () => {
		const wrong: string[] = [];
		const seen: Record<string, number> = {};
		for (let seed = 0; seed < 800; seed++) {
			const c = new Chance(`rolls ${seed}`);
			const w = new Chance(`watching ${seed}`);
			let n = 0;
			const chance: Chances = {
				deck: () => c.order(DECK.map((x) => [x, 1] as const)),
				id: () => `x${++n}`,
				die: (sides) => c.between(1, sides)
			};
			const done: Step[] = [plan(emptyFight(), { type: 'join', who: cast }, chance)];
			const stood: Fight[] = [emptyFight(), apply(emptyFight(), done[0]!)];
			let watched = replayWatched(done);
			for (let i = 0; i < 60 && stood.at(-1)!.combatants.length; i++) {
				// Planning looks at the fight and leaves it as it was: to change it is an error.
				const f = frozen(stood.at(-1)!);
				let a = i % 4 === 3 ? watching(w, f) : ask(c, f);
				let step: Step;
				try {
					const own = w.next() < 0.35 ? playing(w, watched) : undefined;
					if (own) {
						a = own.ask();
						const did = `player ${own.what}`;
						seen[did] = (seen[did] ?? 0) + 1;
					}
					step = JSON.parse(JSON.stringify(plan(f, a, chance)));
				} catch (err) {
					if (err instanceof FightError) continue;
					throw new Error(`seed ${seed}, step ${i}, ${JSON.stringify(a)}`, { cause: err });
				}
				const next = apply(f, step);
				done.push(step);
				watched = frozen(watch(watched, step));
				stood.push(next);
				const kind = a.type === 'check' ? `check ${a.as}` : a.type;
				seen[kind] = (seen[kind] ?? 0) + 1;
				if (!step.text) wrong.push(`seed ${seed}, step ${i}: ${kind} says nothing`);
				for (const x of leaks(watched, i % 2 ? cast[0]!.characterId : 'nobody'))
					wrong.push(`seed ${seed}, step ${i}: a player is sent ${x}`);
				for (const x of problems(next)) wrong.push(`seed ${seed}, step ${i}: ${kind}, ${x}`);
			}
			// Followed step by step, it is what it is when replayed at once.
			expect(replayWatched(done)).toEqual(watched);
			for (const cut of [done.length, done.length - 1, c.between(0, done.length)])
				expect(replay(done.slice(0, cut))).toEqual(stood[cut]);
		}
		expect(wrong.slice(0, 20)).toEqual([]);
		// Everything that can be asked was asked, and answered, many times over.
		const kinds = [
			...PURPOSES.filter((p) => p !== 'cast').map((p) => `check ${p}`),
			...['attack', 'damage', 'soak', 'take', 'waive', 'catch', 'mishap', 'reroll', 'redamage'],
			...['conviction', 'swap', 'close', 'accept', 'cast', 'posture', 'unshake', 'forewarn'],
			...['finish', 'forgo', 'show', 'hide', 'known', 'reveal', 'share', 'actions'],
			...['map', 'mapseen', 'paint', 'place', 'unplace'],
			...[
				'attack',
				'damage',
				'redamage',
				'reroll',
				'settle',
				'move',
				'declare',
				'act',
				'end',
				'hold',
				'go',
				'posture',
				'try',
				'test',
				'support',
				'grapple',
				'push',
				'heal',
				'cast'
			].map((k) => `player ${k}`),
			...['reload', 'benny', 'soak', 'roll'].map((k) => `player ${k}`)
		];
		expect(kinds.filter((k) => !((seen[k] ?? 0) >= 5)).map((k) => `${k} ${seen[k]}`)).toEqual([]);
	}, 120_000);
});

describe('Edges, Hindrances and abilities in a fight', () => {
	const KINDS = ['edge', 'hindrance', 'ability', 'augmentation'] as const;
	it('says of every one in the ruleset whether it matters in a fight', () => {
		const silent = KINDS.flatMap((k) =>
			rules
				.all(k)
				.filter((x) => !x.combat)
				.map((x) => `${k} ${x.id}`)
		);
		expect(silent).toEqual([]);
	});
	it('knows what every skill is linked to, so that a Test with it is resisted', () => {
		const all = rules.all('skill');
		expect(all.length).toBeGreaterThan(25);
		for (const k of all) expect(linkedTo(k.id), k.id).toBe(k.attribute);
	});
	it('works out, or reminds the GM of, each that matters', () => {
		for (const k of KINDS)
			for (const x of rules.all(k))
				if (x.combat?.length && !isAutomated(x.id)) expect(x.summary, x.id).toBeTruthy();
	});
	it('reads every one it claims to', () => {
		const here = new URL('.', import.meta.url);
		const code = readdirSync(here)
			.filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts'))
			.map((n) => readFileSync(new URL(n, here), 'utf8'))
			.join('\n')
			.replace(/export const AUTOMATED[\s\S]*?\] as const/, '');
		// Size and fast regeneration are read by what they do rather than by name.
		const known = ['size', 'regeneration-fast'];
		expect(AUTOMATED.filter((id) => !known.includes(id) && !code.includes(`'${id}'`))).toEqual([]);
		const listed = new Set(KINDS.flatMap((k) => rules.all(k).map((x) => x.id)));
		expect(AUTOMATED.filter((id) => !listed.has(id))).toEqual([]);
	});
});
