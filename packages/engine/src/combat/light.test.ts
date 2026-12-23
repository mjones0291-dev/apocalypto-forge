import { describe, expect, it } from 'vitest';
import { evaluate } from '../evaluate.ts';
import { testData, testVeterans } from '../test-data.ts';
import { fighter, type Arm, type Fighter } from './fighter.ts';
import { castMods } from './act.ts';
import { isCold, lightMods } from './light.ts';
import { AttackOptions, CheckAsk, Target, type RollInput } from './matter.ts';
import { active, checkMods, targetMods } from './mods.ts';
import { plusses } from './roll.ts';
import { extra, joins, m4, sheet, Table, trait, vest } from './test-table.ts';

/** Ada, with this to see by, and a Raider, in this light: what is left of it when she fires. */
function left(
	light: number,
	ada: Partial<Fighter> = {},
	foe: Partial<Fighter> = {},
	arm: Arm = m4
): number {
	const t = new Table(joins('Ada', { arms: [arm], ...ada }), joins('Raider', foe, extra));
	if (light) t.do({ type: 'light', light });
	const f = t.fight;
	const [a, b] = f.combatants;
	const at = Target.parse({ id: b!.id });
	const mods = targetMods(f, a!, b!, arm, AttackOptions.parse({}), at);
	return plusses(mods.filter((m) => m.key === 'light' || m.key === 'eyes'));
}
const all = (ada: Partial<Fighter>, foe?: Partial<Fighter>, arm?: Arm) =>
	[-2, -4, -6].map((n) => left(n, ada, foe, arm));

describe('light', () => {
	it('is set for the whole fight, and counts against every attack in it', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, extra));
		const fire = (options: object = {}): RollInput => ({
			type: 'attack',
			by: [t.id('Ada')],
			arm: m4.key,
			at: [{ id: t.id('Raider') }],
			options
		});
		const total = () => t.attack.shots[0]!.total;
		t.do({ type: 'light', light: -4 });
		expect(t.steps.at(-1)!.text).toBe('The light is now: Dark.');
		t.roll(fire(), 7, 2);
		expect(total()).toBe(3);
		t.roll({ type: 'close' });
		// One attack may be made in another light, a full one among them.
		t.roll(fire({ light: 0 }), 7, 2);
		expect(total()).toBe(7);
		t.roll({ type: 'close' });
		expect(() => t.do({ type: 'light', light: -4 })).toThrow(/Nothing changed/);
		expect(() => t.do({ type: 'light', light: -3 })).toThrow(/Pick a light/);
	});
	it('takes 2, 4 or 6, less the best way of seeing in it', () => {
		const see = (id: string) => ({ traits: [trait(id)] });
		expect(all({})).toEqual([-2, -4, -6]);
		expect(all(see('cat-eyes'))).toEqual([0, 0, -6]);
		expect(all(see('low-light-vision'))).toEqual([0, 0, -6]);
		expect(all(see('improved-cat-eyes'))).toEqual([0, 0, 0]);
		expect(all(see('enhanced-vision'))).toEqual([0, 0, -2]);
		expect(all(see('infravision'))).toEqual([-1, -2, -3]);
		expect(all({ traits: [trait('infravision'), trait('enhanced-vision')] })).toEqual([0, 0, -2]);
	});
	it('counts goggles, optics and scopes', () => {
		const goggles = {
			sights: [{ name: 'Night-vision goggles', key: 'g', kind: 'goggles' as const }]
		};
		const monocular = { sights: [{ name: 'the monocular', key: 'm', kind: 'thermal' as const }] };
		expect(all(goggles)).toEqual([0, 0, -6]);
		// Held to the eye, it is no help in aiming a rifle.
		expect(all(monocular)).toEqual([-2, -4, -6]);
		expect(all({}, {}, { ...m4, notes: 'integral optic' })).toEqual([0, 0, -2]);
		expect(all({}, {}, { ...m4, gear: 'M4 with a thermal scope' })).toEqual([0, 0, -2]);
		for (const name of ['TALOS powered assault armor', 'Republic helmet'])
			expect(all({ worn: [{ ...vest, name }] })).toEqual([0, 0, -2]);
	});
	it('knows the dead are cold, unless the GM says otherwise', () => {
		const dead = { traits: [trait('undead')] };
		const scope = { ...m4, gear: 'M4 with a thermal scope' };
		expect(all({}, dead, scope)).toEqual([-2, -4, -6]);
		expect(all({ traits: [trait('infravision')] }, dead)).toEqual([-2, -4, -6]);
		// The M2022's sees by light as well as heat.
		expect(all({}, dead, { ...m4, notes: 'integral optic' })).toEqual([0, 0, -2]);
		const t = new Table(joins('Ada'), joins('Ghoul', dead, extra));
		const ghoul = () => t.fight.combatants[1]!;
		expect(isCold(t.fight, ghoul())).toBe(true);
		t.do({ type: 'cold', ids: [ghoul().id], cold: false });
		expect(isCold(t.fight, ghoul())).toBe(false);
	});
	it('counts Darksight for as long as it lasts, and more of it with a raise', () => {
		const t = new Table(joins('Ada'));
		const seen = (name: string) => {
			t.change('Ada', { conditions: [{ name }] });
			const [a] = t.fight.combatants;
			return plusses(lightMods(t.fight, a!, -6));
		};
		expect(seen('Darksight')).toBe(-2);
		expect(seen('Darksight (raise)')).toBe(0);
		expect(seen('Blessed')).toBe(-6);
	});
	it('counts goggles no more once they are worn out', () => {
		const t = new Table(
			joins('Ada', { sights: [{ name: 'Night-vision goggles', key: 'NVGs', kind: 'goggles' }] })
		);
		const eyes = () => plusses(lightMods(t.fight, t.fight.combatants[0]!, -4));
		expect(eyes()).toBe(0);
		t.change('Ada', { wear: { NVGs: 10 } });
		expect(eyes()).toBe(-4);
	});
	it('bears on rolls made by eye, is offered for the rest, and is left out of recovery', () => {
		const t = new Table(joins('Ada'), joins('Raider', {}, extra));
		t.do({ type: 'light', light: -4 });
		const f = t.fight;
		const [a, b] = f.combatants;
		const on = (as: string, trait: string) =>
			checkMods(f, a!, CheckAsk.parse({ type: 'check', who: [a!.id], as, trait, to: b!.id }), trait)
				.filter((m) => m.key === 'light')
				.map((m) => m.on);
		expect(on('trait', 'notice')).toEqual([true]);
		expect(on('grapple', 'athletics')).toEqual([true]);
		expect(on('test', 'intimidation')).toEqual([false]);
		expect(on('unshake', 'spirit')).toEqual([]);
		expect(on('fear', 'spirit')).toEqual([]);
	});
	const mage = (more: Partial<Fighter> = {}) =>
		joins(
			'Ada',
			{
				caster: {
					background: 'blessed',
					skill: 'faith',
					die: { die: 8 },
					untrained: false,
					military: 0,
					places: [],
					powers: [
						{ id: 'darksight', name: 'Darksight', pp: '1', range: 'Smarts', duration: '1 hour' }
					]
				},
				...more
			},
			{ powerPoints: 10 }
		);
	it('counts against a power used on somebody else, and is offered for one on oneself (p. 102)', () => {
		const t = new Table(mage(), joins('Ben'));
		t.do({ type: 'light', light: -2 });
		const [a, b] = t.fight.combatants;
		const light = (on: string[]) =>
			castMods(t.fight, a!, { power: 'x', place: 0, military: false, short: 0, actions: 1, on })
				.filter((m) => m.key === 'light')
				.map((m) => m.on);
		expect(light([b!.id])).toEqual([true]);
		expect(light([a!.id, b!.id])).toEqual([true]);
		expect(light([a!.id])).toEqual([false]);
		expect(light([])).toEqual([false]);
	});
	it('is lifted by Darksight cast in the fight, with a success or a raise', () => {
		for (const [die, rest] of [
			[5, -2],
			[7, -2],
			[2 + 8, 0]
		] as const) {
			const t = new Table(mage({ traits: [trait('improved-cat-eyes')] }), joins('Ben'));
			t.do({ type: 'light', light: -6 });
			const faces = die > 8 ? [8, die - 8, 2] : [die, 2];
			t.roll(
				{ type: 'cast', by: t.id('Ada'), power: 'darksight', cost: 1, on: [t.id('Ben')] },
				...faces
			);
			t.roll({ type: 'accept' });
			const ben = t.fight.combatants[1]!;
			expect(ben.state.conditions).toHaveLength(1);
			expect(plusses(lightMods(t.fight, ben, -6))).toBe(rest);
		}
	});
	it('goes with what makes up for it: neither counts without the other', () => {
		const t = new Table(joins('Ada', { traits: [trait('cat-eyes')] }));
		const [a] = t.fight.combatants;
		const total = (on: boolean, flip: string[]) =>
			plusses(active(lightMods(t.fight, a!, -4, { on }), flip, []));
		expect(total(true, [])).toBe(0);
		expect(total(true, ['light'])).toBe(0);
		expect(total(true, ['eyes'])).toBe(-4);
		expect(total(false, [])).toBe(0);
		expect(total(false, ['light'])).toBe(0);
	});
	it('knows the armor with optics of its own by the names the rules give it', () => {
		const { rules } = testData();
		for (const id of ['talos', 'republic-helmet']) {
			const base = testVeterans()[0]!;
			const doc = { ...base, gear: [], worn: { armor: [id] } };
			const real = fighter(doc, evaluate(doc, rules), rules);
			const t = new Table(joins('Ada', { worn: real.worn }));
			expect(plusses(lightMods(t.fight, t.fight.combatants[0]!, -6)), id).toBe(-2);
		}
	});
	it('finds what sees in the dark on a gear list, and leaves a scope to its rifle', () => {
		const { rules } = testData();
		const doc = {
			...testVeterans()[0]!,
			gear: ['NVGs (Wear 2)', 'thermal monocular', 'M4 with a thermal scope', 'a lantern']
		};
		const x = fighter(doc, evaluate(doc, rules), rules);
		expect(x.sights).toEqual([
			{ name: 'Night-vision goggles', key: 'NVGs', kind: 'goggles' },
			{ name: 'the thermal monocular', key: 'thermal monocular', kind: 'thermal' }
		]);
		expect(x.arms.some((a) => a.gear === 'M4 with a thermal scope')).toBe(true);
		expect(sheet().sights).toBeUndefined();
	});
});
