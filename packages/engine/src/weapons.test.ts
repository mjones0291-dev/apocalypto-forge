import { describe, expect, it } from 'vitest';
import type { CharacterDoc } from './character.ts';
import { evaluate } from './evaluate.ts';
import { netDice } from './sheet.ts';
import { testData, testVeterans } from './test-data.ts';
import { playProfile } from './combat/state.ts';
import { isAdvanced, offSpecialization, specName, weaponLines, weaponsIn } from './weapons.ts';

const data = testData();
const { rules } = data;
const veterans = testVeterans();
const lines = (doc: CharacterDoc) => weaponLines(doc, evaluate(doc, rules), rules);

describe('weapons from the gear list', () => {
	it('names every weapon the fixtures and archetypes carry', () => {
		const gear = new Set([
			...veterans.flatMap((v) => v.gear),
			...data.profiles.flatMap((p) => p.doc.gear),
			// The archetypes' kits, wherever they stand in the file.
			...[...JSON.stringify(data.archetypes).matchAll(/"gear":(\[[^\]]*\])/g)].flatMap(
				(m) => JSON.parse(m[1]!) as string[]
			)
		]);
		const table = Object.fromEntries(
			[...gear].sort().map((g) => [
				g,
				weaponsIn(g, rules)
					.map((w) => w.profile.name)
					.join(' + ')
			])
		);
		expect(table).toMatchSnapshot();
	});

	it('knows the rest of Section 8, on foot and on a mount', () => {
		const waylon = veterans.find((v) => v.name.includes('Waylon'))!;
		const gear = ['PK', 'M2HB', 'MG-42', 'M60', 'M72 LAW', 'Claymore mine', 'Smoke grenade'];
		const got = lines({ ...waylon, gear });
		expect(got.map((w) => w.name)).toEqual(['PK', 'M2HB', 'MG-42', 'M60', 'M72 LAW']);
		const [pk, m2, , , law] = got;
		// Min Str is d10 in the hands, and nothing at all on a bipod or tripod.
		const short = pk!.penalties.find((x) => x.reason === 'Min Str')?.value ?? 0;
		expect(short).toBeLessThan(0);
		expect(pk!.mounted).toBe(pk!.modifier - short);
		expect(pk!.mountOnly).toBeUndefined();
		expect(m2).toMatchObject({ mountOnly: true });
		expect(law!.mounted).toBeUndefined();
	});
	it('knows how long each gun takes to load', () => {
		const waylon = veterans.find((v) => v.name.includes('Waylon'))!;
		const doc = {
			...waylon,
			gear: [
				'PK',
				'RPK',
				'Browning BAR',
				'Kentucky rifle',
				'Cap-and-ball revolver, .36',
				'M4',
				'Revolver'
			]
		};
		const { guns } = playProfile(doc, evaluate(doc, rules), rules).gear;
		const of = (name: string) => guns.find((g) => g.name.startsWith(name))!;
		expect([of('PK').load, of('RPK').load, of('Browning').load]).toEqual([2, undefined, undefined]);
		expect(of('Kentucky')).toMatchObject({ load: 4, foreign: true });
		expect(of('Kentucky').mag).toBeUndefined();
		expect(of('Cap')).toMatchObject({ mag: true, slow: true });
		expect(of('Revolver').foreign).toBe(true);
		expect(of('M4').foreign).toBeUndefined();
	});
	it('has every price in Section 13, and none for what is never sold', () => {
		const cost = (id: string) => rules.get('weapon', id)!.cost;
		expect([cost('hunting-rifle'), cost('m1-garand'), cost('knife')]).toEqual([60, 70, 2]);
		expect([cost('pk'), cost('m60'), cost('at-4')]).toEqual([null, null, null]);
		expect(cost('thompson')).toBeUndefined();
		expect(rules.all('weapon').filter((w) => w.cost && isAdvanced(w))).toEqual([]);
	});
	it('finds each weapon by the name the list adds it with', () => {
		for (const w of rules.all('weapon')) {
			if (w.spec === 'none' || w.damage === 'none') continue;
			const ids = weaponsIn(w.name, rules).flatMap((x) => x.id ?? []);
			expect(new Set(ids), w.name).toEqual(new Set([w.id]));
		}
	});

	it('takes the longest name, and not what a weapon passes for', () => {
		const names = (g: string) => weaponsIn(g, rules).map((w) => w.id);
		expect(names('Republic AA-12 with flechettes, disguised as a standard AA-12')).toEqual([
			'republic-aa-12'
		]);
		expect(names('Republic auto shotgun disguised as a 12-gauge pump shotgun')).toEqual([
			'republic-auto-shotgun'
		]);
		expect(names('bowstring')).toEqual([]);
		expect(names('axes to grind')).toEqual([]);
	});

	it('takes names that run together for one weapon', () => {
		const names = (g: string) => weaponsIn(g, rules).map((w) => w.profile.name);
		expect(names('Winchester hunting rifle')).toEqual(['Hunting rifle']);
		expect(names('Winchester Model 70 hunting rifle, 40 rounds')).toEqual(['Hunting rifle']);
		expect(names('Winchester lever-action rifle')).toEqual(['Lever-action rifle']);
		expect(names('lever-action deer rifle')).toEqual(['Lever-action rifle']);
		expect(names('Winchester')).toEqual(['Lever-action rifle']);
		// The make or model, wherever it stands, and else the last.
		expect(names('Glock service pistol')).toEqual(['Glock 17']);
		expect(names('Beretta 9mm pistol')).toEqual(['Beretta 92F']);
		expect(new Set(weaponsIn('Mossberg pump shotgun', rules).map((w) => w.id)).size).toBe(1);
		expect(new Set(weaponsIn('double-barreled sawed-off shotgun', rules).map((w) => w.id))).toEqual(
			new Set(['sawed-off-shotgun'])
		);
	});

	it('still finds two weapons on one line', () => {
		const ids = (g: string) => weaponsIn(g, rules).map((w) => w.id);
		expect(ids('hunting rifle and knife')).toEqual(['hunting-rifle', 'knife']);
		expect(ids('Winchester, hunting rifle')).toEqual(['lever-action', 'hunting-rifle']);
		expect(ids('hunting rifle with bayonet')).toEqual(['hunting-rifle', 'bayonet']);
	});

	it('reads a profile written beside the name', () => {
		expect(weaponsIn('crossbow (15/30/60, 2d6, AP 2)', rules)[0]!.profile).toMatchObject({
			name: 'Crossbow',
			spec: 'shooting/bow',
			range: '15/30/60',
			damage: '2d6',
			ap: 2
		});
		expect(weaponsIn('frost blade (Str+d8+2)', rules)[0]!.profile).toMatchObject({
			name: 'Frost blade',
			skill: 'fighting',
			damage: 'Str+d8+2'
		});
		expect(weaponsIn("a map (the way to Doc's place)", rules)).toEqual([]);
	});

	it('fires the launcher under a rifle as Support Weapons', () => {
		const gl = weaponsIn('M2022 battle rifle with GL (Wear 1)', rules).map((w) => w.profile);
		expect(gl.map((p) => p.name)).toEqual([
			'M2022 Battle Rifle',
			'M2022 GL, infantry',
			'M2022 GL, vehicle'
		]);
		expect(gl.slice(1).every((p) => p.spec === 'shooting/support')).toBe(true);
	});
});

describe('off specialization (Section 4)', () => {
	it('is −2 for a shared row or column of the Shooting grid and −4 otherwise', () => {
		const own = ['Long Gun, Manual'];
		expect(offSpecialization('shooting/long-gun/manual', own)).toBe(0);
		expect(offSpecialization('shooting/long-gun/self-loading', own)).toBe(-2);
		expect(offSpecialization('shooting/pistol/manual', own)).toBe(-2);
		expect(offSpecialization('shooting/pistol/self-loading', own)).toBe(-4);
		expect(offSpecialization('shooting/support', own)).toBe(-2);
		expect(offSpecialization('shooting/bow', ['Support Weapons'])).toBe(-2);
		expect(offSpecialization('shooting/pistol/manual', ['Bow'])).toBe(-4);
		// Door guns are Support Weapons; what a pilot fires is not (GM ruling, 27 December 2026).
		expect(offSpecialization('shooting/aircraft', ['Aircraft Weapons'])).toBe(0);
		expect(offSpecialization('shooting/aircraft', own)).toBe(-2);
		expect(offSpecialization('shooting/support', ['Aircraft Weapons'])).toBe(-2);
		expect(offSpecialization('shooting/long-gun/manual', ['Aircraft Weapons'])).toBe(-4);
	});

	it('is −2 for Fighting, and nothing where no specialization is written down', () => {
		expect(offSpecialization('fighting/axe-club', ['Unarmed'])).toBe(-2);
		expect(offSpecialization('fighting/axe-club', [])).toBe(0);
		expect(offSpecialization('athletics', ['Unarmed'])).toBe(0);
	});

	it("spells specializations as the ruleset's skills do", () => {
		const listed = ['shooting', 'fighting'].flatMap(
			(s) => rules.get('skill', s)?.specializations ?? []
		);
		const specs = new Set(rules.all('weapon').map((w) => specName(w.spec)));
		for (const s of specs) if (s) expect(listed).toContain(s);
	});
});

describe('weapon lines', () => {
	const line = (name: string, weapon: string) =>
		lines(veterans.find((v) => v.name.includes(name))!).find((w) => w.name === weapon)!;

	it('gives net dice and Strength in the damage', () => {
		expect(netDice(line('Anathema', 'Republic battle rifle'))).toBe('d6');
		expect(netDice(line('Anathema', 'Republic battle rifle, GL, infantry'))).toBe('d6−2');
		expect(line('Anathema', 'Bowie knife').dice).toBe('d6+d4+1');
		expect(netDice(line('Lars', 'ASR 2022'))).toBe('d10+2');
	});

	it('fixes a bayonet to the rifle, as a Pole Arm', () => {
		const fixed = line('Don Wulf', 'Bayonet, fixed to the rifle');
		expect(fixed.notes).toMatch(/^silver; /);
		// Fighting d10+1 with his implant, and −2 for Pole Arm.
		expect(netDice(fixed)).toBe('d10−1');
		expect(fixed.dice).toBe('d10+d6');
		// Waylon has Short Blade: his penalty is only for the bayonet on the rifle.
		expect(line('Waylon', 'Bayonet, in the hand').penalties).toEqual([]);
		expect(line('Waylon', 'Bayonet, fixed to the rifle').penalties).toHaveLength(1);
	});

	it("puts a creature's natural weapons last, its own bonus after the dice", () => {
		const bear = data.profiles.find((p) => p.id === 'bear')!.doc;
		expect(lines(bear).map((w) => [w.name, w.dice])).toEqual([['Bite/Claws', 'd12+d6+2']]);
	});

	it('holds a weak arm to its own die, and to −1 a step with a gun (SWADE p. 67)', () => {
		const folk = data.profiles.find((p) => p.id === 'plain-folk')!.doc;
		const weak = {
			...folk,
			build: {
				...folk.build,
				attributes: { agility: 6, smarts: 6, spirit: 6, strength: 4, vigor: 6 }
			},
			gear: ['long sword', 'double-barreled shotgun']
		} as CharacterDoc;
		const [sword, gun] = lines(weak);
		expect(sword).toMatchObject({ capped: 'Str+d4', dice: 'd4+d4', weak: true });
		expect(gun!.penalties).toContainEqual({ value: -1, reason: 'Min Str' });
	});
});
