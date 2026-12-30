import type { CompiledItem } from '@sw-char/data';
import { describe, expect, it } from 'vitest';
import { Rules } from '../rules.ts';
import { testRules } from '../test-data.ts';
import { compareVehicles } from './compare.ts';
import { evaluateVehicle, modSlots } from './evaluate.ts';
import { batteryOf, suggestedGallonsPerDay } from './power.ts';
import { vehicleMarkdown, vehicleProfile, vehicleText, vehicleToughness } from './profile.ts';
import { mphOf, speedPenalty } from './tables.ts';
import { VehicleDoc, type VehicleInput } from './vehicle.ts';
import { vehicleWorksheet } from './worksheet.ts';

const rules = testRules('gm');
type Mods = Record<string, number>;
const mods = (m: Mods) => Object.entries(m).map(([id, count]) => ({ id, count }));
const doc = (input: Partial<VehicleInput>): VehicleDoc =>
	VehicleDoc.parse({
		schema: 1,
		ruleset: rules.ruleset.id,
		name: 'Test',
		size: 5,
		locomotion: ['wheeled'],
		...input
	});
const judge = (input: Partial<VehicleInput>, r = rules, opts = {}) =>
	evaluateVehicle(doc(input), r, opts);
const codes = (ev: ReturnType<typeof judge>, severity: string) =>
	ev.issues.filter((i) => i.severity === severity).map((i) => i.code);
const errors = (ev: ReturnType<typeof judge>) =>
	ev.issues.filter((i) => i.severity === 'error').map((i) => i.message);

/** What the two real designs come to, in mechanics only. */
const AIR_MODS = {
	'stealth-system': 1,
	handling: 2,
	'increased-speed': 2,
	'artificial-intelligence': 2,
	'crew-seating': 1,
	armor: 1,
	stabilizer: 1,
	'am-ecm': 1,
	'av-system': 1
};
const helicopter = (
	over: Partial<VehicleInput> = {},
	m: Mods = AIR_MODS
): Partial<VehicleInput> => ({
	name: 'Helicopter',
	size: 8,
	locomotion: ['vtol'],
	advanced: ['stealth', 'flight-controls', 'propulsion', 'ai', 'armor'],
	mods: mods(m),
	weapons: [
		{ id: 'cp-50-caliber', place: 'chin' },
		{ id: 'cp-minigun', mount: 'pintle', place: 'one door' }
	],
	loadSlots: 2,
	loadOptions: ['cargo', 'recon-drones', 'load-rockets', 'load-hellfire'],
	crew: { operators: 3, passengers: 6 },
	mv: 50,
	weights: [
		{ item: 'Basic aircraft', lb: 10250 },
		{ item: 'Occupants', lb: 2000 },
		{ item: 'Systems', lb: 2017 }
	],
	power: { by: 'energy', gallons: 400, battery: { lb: 1900 }, cruiseKw: 1200 },
	...over
});

const CARRIER_MODS = {
	toughness: 5,
	armor: 5,
	'increased-speed': 1,
	'four-wheel-drive': 1,
	'passenger-pod': 1,
	'av-system': 1,
	stabilizer: 1
};
const CARRIER_GUNS = [
	{ id: 'cp-50-caliber', mount: 'remote' as const },
	{ id: 'cp-grenade-launcher', mount: 'remote' as const }
];
const carrier = (
	over: Partial<VehicleInput> = {},
	m: Mods = CARRIER_MODS
): Partial<VehicleInput> => ({
	name: 'Carrier',
	size: 7,
	advanced: ['armor'],
	mods: mods(m),
	weapons: CARRIER_GUNS,
	equipment: [{ name: 'Two drones and launcher', slots: 1 }],
	loadSlots: 2,
	loadOptions: ['cargo'],
	loads: ['cargo', 'cargo'],
	crew: { operators: 2, passengers: 9 },
	mv: 14,
	weights: [
		{ item: 'Hull, armor, engine and wheels', lb: 24000 },
		{ item: 'Weapons', lb: 1000 },
		{ item: 'Interior', lb: 500 },
		{ item: 'Electronics', lb: 500 },
		{ item: 'Drones', lb: 300 },
		{ item: 'Occupants', lb: 2450 },
		{ item: 'Cargo', lb: 2000 }
	],
	power: { by: 'day', gallons: 125, gallonsPerDay: 25, roadMiles: 150, countryMiles: 70 },
	...over
});
/** The carrier as its player asked for it. */
const second = () =>
	carrier(
		{
			loadSlots: 0,
			loadOptions: [],
			loads: [],
			weapons: [...CARRIER_GUNS, { id: 'cp-70mm-rocket-vertical', mount: 'fixed' }],
			weights: [
				{ item: 'Hull, armor, engine and wheels', lb: 24000 },
				{ item: 'Weapons', lb: 1000 },
				{ item: 'Interior', lb: 500 },
				{ item: 'Electronics', lb: 550 },
				{ item: 'Life support', lb: 250 },
				{ item: 'Drones', lb: 300 },
				{ item: 'Rockets', lb: 450 },
				{ item: 'Occupants', lb: 2450 },
				{ item: 'Larger tanks', lb: 200 }
			],
			power: { by: 'day', gallons: 283, gallonsPerDay: 25, roadMiles: 150, countryMiles: 70 }
		},
		{ ...CARRIER_MODS, 'targeting-system': 1, sealed: 1, 'reduced-handling': 1 }
	);

describe('slots', () => {
	it('rounds half of Size up, whether paid or given back (SFC p. 166)', () => {
		expect([modSlots('half', 7), modSlots('half', 8), modSlots('size', 7)]).toEqual([4, 4, 7]);
		expect([modSlots('-half', 7), modSlots('-half', 8), modSlots(-2, 7)]).toEqual([-4, -4, -2]);
	});

	it.each([
		['armor', 1, 1, 0],
		['armor', 5, 5, 2],
		['armor', 7, 7, 3],
		['artificial-intelligence', 2, 2, 1],
		['handling', 2, 8, 4]
	])('halves the total of %s taken %i times, rounding down (SFC p. 64)', (id, n, full, cost) => {
		const ev = judge({
			size: 8,
			advanced: ['armor', 'ai', 'flight-controls'],
			mods: mods({ [id]: n })
		});
		expect(ev.lines[0]).toMatchObject({ full, cost });
	});

	it('halves the total even when the Mod is listed twice', () => {
		const armor = [{ id: 'armor' }, { id: 'armor' }, { id: 'armor' }];
		expect(judge({ advanced: ['armor'], mods: armor }).slots.used).toBe(1);
	});

	it('halves the total even when each entry has its own label', () => {
		const as = (id: string, n: number) =>
			Array.from({ length: n }, (_, i) => ({ id, text: `label ${i}` }));
		const advanced = ['armor' as const, 'ai' as const];
		expect(judge({ advanced, mods: as('armor', 5) }).slots.used).toBe(2);
		expect(judge({ advanced, mods: as('artificial-intelligence', 2) }).slots.used).toBe(1);
	});

	it('halves nothing outside the areas set', () => {
		expect(judge({ mods: mods({ armor: 5 }) }).slots.used).toBe(5);
		expect(judge({ advanced: ['armor'], mods: mods({ toughness: 5 }) }).slots.used).toBe(5);
	});

	it('halves Toughness by an area of its own, apart from Armor (Matt, 30 December 2026)', () => {
		const both = mods({ armor: 5, toughness: 5 });
		const used = (advanced: VehicleInput['advanced']) => judge({ advanced, mods: both }).slots.used;
		expect(used([])).toBe(10);
		expect(used(['armor'])).toBe(7);
		expect(used(['toughness'])).toBe(7);
		expect(used(['armor', 'toughness'])).toBe(4);
		const d = judge({ advanced: ['toughness'], mods: both }).derived;
		expect(vehicleToughness(d)).toBe(vehicleToughness(judge({ mods: both }).derived));
	});

	it('halves the controls and the whole drivetrain of a ground vehicle', () => {
		const ground = (id: string, count: number, advanced: VehicleInput['advanced']) =>
			judge({ size: 7, advanced, mods: mods({ [id]: count }) }).slots.used;
		expect(ground('handling', 1, ['flight-controls'])).toBe(2);
		expect(ground('increased-speed', 1, ['propulsion'])).toBe(2);
		expect(ground('four-wheel-drive', 1, ['propulsion'])).toBe(0);
		expect(ground('amphibious', 2, ['propulsion'])).toBe(2);
		expect(ground('boosters', 4, ['propulsion'])).toBe(2);
		expect(ground('four-wheel-drive', 1, ['flight-controls', 'armor'])).toBe(1);
		expect(ground('energy-pod', 1, ['propulsion'])).toBe(4);
	});

	it('takes a design with every area advanced', () => {
		const every = ['stealth', 'flight-controls', 'propulsion', 'ai', 'armor', 'toughness'] as const;
		expect(judge({ advanced: [...every], advancedAsked: [...every] }).ok).toBe(true);
	});

	it('charges half of Size for a second form of locomotion (SFC p. 164)', () => {
		const ev = judge({ locomotion: ['wheeled', 'hover'] });
		expect(ev.slots.used).toBe(3);
		expect(ev.derived.speeds.map((s) => s.speedRating)).toEqual([5, 6]);
	});

	it('halves a Fixed weapon but not its reloads, and adds 1 for each linked barrel', () => {
		const used = (w: object) =>
			judge({ size: 10, weapons: [{ id: 'cannon-heavy', ...w }] }).slots.used;
		expect(used({})).toBe(5);
		expect(used({ mount: 'fixed' })).toBe(3);
		expect(used({ mount: 'fixed', reloads: 2 })).toBe(5);
		expect(used({ linked: 4 })).toBe(8);
	});

	it('never halves a launcher with its reloads, Fixed or not', () => {
		const ids = rules
			.all('vehicle-weapon')
			.map((w) => w.id)
			.filter((id) => /^(missile|rocket|bomb)-|^(hellfire|stinger|cp-70mm-rocket)$/.test(id));
		expect(ids).toHaveLength(12);
		for (const id of ids)
			expect(judge({ size: 10, weapons: [{ id, mount: 'fixed', reloads: 2 }] }).slots.used).toBe(3);
	});

	it('says how much cargo the unused slots hold', () => {
		const ev = judge({ mods: mods({ armor: 5 }) });
		expect(ev.issues.find((i) => i.code === 'free-slots')?.message).toBe(
			'10 slots unused: 1250 cubic feet of cargo.'
		);
	});
});

describe('the helicopter', () => {
	const ev = judge(helicopter());

	it('uses 24 of 24 slots, 38 at full cost', () => {
		expect(ev.slots).toEqual({ total: 24, used: 24, free: 0, full: 38 });
	});

	it('has the figures of the finished design', () => {
		expect(ev.derived).toMatchObject({
			frame: 'Huge',
			scale: 4,
			handling: 1,
			speedRating: 10,
			mph: 160,
			toughness: 16,
			armor: 2,
			heavyArmor: false,
			wounds: 5,
			places: 10
		});
		expect(errors(ev)).toEqual([]);
	});

	it('weighs 18,967 lb of 24,000, and flies 910 miles', () => {
		expect(Math.round(ev.weight.total)).toBe(18967);
		expect(ev.weight.limit).toBe(24000);
		const r = ev.range;
		if (r?.by !== 'energy') throw new Error('range by energy');
		expect(r.both.hours).toBeCloseTo(5.68, 2);
		expect(Math.round(r.both.miles / 10) * 10).toBe(910);
		expect(Math.round(r.battery.hours * 60)).toBe(8);
		expect(Math.round(r.battery.miles / 10) * 10).toBe(20);
	});

	it('holds Toughness before Armor to the Guide, apart from Armor, and returns no slots', () => {
		const m: Mods = { ...AIR_MODS, toughness: 5 };
		delete m['crew-seating'];
		const more = judge(helicopter({ weapons: [], crew: { operators: 2, passengers: 3 } }, m));
		expect(more.slots.used).toBe(23);
		expect(vehicleToughness(more.derived)).toBe('16 (2)');
		expect(codes(more, 'info')).toContain('aircraft-limit');
		expect(errors(more)).toEqual([]);
	});

	it('holds Armor to the Guide', () => {
		const m: Mods = { ...AIR_MODS, armor: 3 };
		delete m.stabilizer;
		const more = judge(helicopter({}, m));
		expect(more.slots.used).toBe(24);
		expect(vehicleToughness(more.derived)).toBe('18 (4)');
		expect(codes(more, 'info')).toContain('aircraft-limit');
	});

	it('does not hold a drone to the Guide, but gives it no Heavy Armor', () => {
		const drone = judge({
			size: 8,
			locomotion: ['vtol'],
			crew: { operators: 0, passengers: 0 },
			mods: mods({ drone: 1, 'remote-control': 1, armor: 4, toughness: 2 })
		});
		expect(vehicleToughness(drone.derived)).toBe('25 (8)');
		expect(drone.derived.heavyArmor).toBe(false);
		expect(drone.derived.places).toBe(0);
	});

	it('warns that a load outside stops the Stealth System', () => {
		const armed = judge(helicopter({ loads: ['load-hellfire', 'cargo'] }));
		expect(codes(armed, 'warning')).toEqual(['stealth-load']);
		expect(codes(ev, 'warning')).toEqual([]);
	});

	it('counts full slots until the GM grants the areas asked for, and says what it would be', () => {
		const wanted = helicopter({ advanced: [], advancedAsked: helicopter().advanced });
		const asking = judge(wanted);
		expect(asking.slots).toMatchObject({ used: 38, ifGranted: 24 });
		expect(errors(asking)).toEqual([
			'It uses 38 of 24 Mod slots, or 24 if the GM grants the advanced areas asked for.'
		]);
		expect(codes(asking, 'info')).toContain('advanced-asked');
	});
});

describe('the carrier', () => {
	const ev = judge(carrier());

	it('uses 21 of 21 slots, 24 at full cost', () => {
		expect(ev.slots).toEqual({ total: 21, used: 21, free: 0, full: 24 });
	});

	it('has the figures of the finished design', () => {
		expect(ev.derived).toMatchObject({
			frame: 'Large',
			scale: 2,
			handling: 0,
			speedRating: 6,
			mph: 60,
			toughness: 25,
			armor: 10,
			heavyArmor: true,
			wounds: 4,
			places: 13
		});
		expect(errors(ev)).toEqual([]);
	});

	it('weighs 31,625 lb of 32,000, and drives 750 miles, or 350 across country', () => {
		expect(ev.weight).toMatchObject({ total: 31625, limit: 32000 });
		expect(ev.range).toEqual({ by: 'day', days: 5, roadMiles: 750, countryMiles: 350 });
		expect(Math.round(suggestedGallonsPerDay(ev.weight.total))).toBe(25);
	});

	it("comes out as the paper has the player's version", () => {
		const p = judge(second());
		expect(p.slots).toMatchObject({ used: 21, total: 21 });
		expect(p.derived.handling).toBe(-1);
		expect(vehicleToughness(p.derived)).toBe('25 (10)');
		expect(p.weight.total).toBe(31681);
		expect(errors(p)).toEqual([]);
		if (p.range?.by !== 'day') throw new Error('range by the day');
		expect(Math.round(p.range.roadMiles)).toBe(1698);
		expect(Math.round(p.range.countryMiles)).toBe(792);
	});

	it('takes seven Armor Mods for three slots with nothing said (GM ruling)', () => {
		const seven = judge(carrier({ loadSlots: 1, loads: ['cargo'] }, { ...CARRIER_MODS, armor: 7 }));
		expect(seven.slots).toMatchObject({ used: 21, total: 21 });
		expect(vehicleToughness(seven.derived)).toBe('29 (14)');
		expect(seven.issues.filter((i) => i.severity !== 'approval')).toEqual([]);
	});

	it('is over its slots with Sealed added', () => {
		expect(errors(judge(carrier({}, { ...CARRIER_MODS, sealed: 1 })))).toEqual([
			'It uses 23 of 21 Mod slots.'
		]);
	});

	it('only warns of too much weight', () => {
		const heavy = judge(carrier({ weights: [{ item: 'Hull', lb: 40000 }] }));
		expect(codes(heavy, 'warning')).toEqual(['overweight']);
		expect(errors(heavy)).toEqual([]);
	});
});

describe('limits', () => {
	it.each<[string, Partial<VehicleInput>, string]>([
		['six of Toughness', { mods: mods({ toughness: 6 }) }, 'mod-max'],
		['a Passenger Pod at Size 8', { size: 8, mods: mods({ 'passenger-pod': 1 }) }, 'mod-size'],
		['Reduced Crew at Size 3', { size: 3, mods: mods({ 'reduced-crew': 1 }) }, 'mod-size'],
		[
			'Handling with Reduced Handling',
			{ mods: mods({ handling: 1, 'reduced-handling': 1 }) },
			'mod-excludes'
		],
		['Sealed with Exposed Crew', { mods: mods({ sealed: 1, 'exposed-crew': 1 }) }, 'mod-excludes'],
		['Armor past the frame', { size: 7, mods: mods({ armor: 15 }) }, ''],
		['Armor further past it', { size: 7, mods: mods({ armor: 16 }) }, 'armor-max'],
		[
			'Four-Wheel Drive on tracks',
			{ locomotion: ['tracked'], mods: mods({ 'four-wheel-drive': 1 }) },
			'mod-locomotion'
		],
		[
			'a Drone nobody steers',
			{ mods: mods({ drone: 1 }), crew: { operators: 0, passengers: 0 } },
			'drone-control'
		],
		['a Drone with a driver', { mods: mods({ drone: 1, 'remote-control': 1 }) }, 'crew-places'],
		['too many aboard', { crew: { operators: 1, passengers: 3 } }, 'crew-places'],
		['a load too many', { loadOptions: ['cargo'], loads: ['cargo'] }, 'loads'],
		['a load the design cannot take', { loadSlots: 1, loads: ['cargo'] }, 'loads'],
		['a weapon the campaign replaces', { weapons: [{ id: 'minigun' }] }, 'replaced'],
		['an unknown Mod', { mods: mods({ nonsense: 1 }) }, 'unknown'],
		['an unknown weapon', { weapons: [{ id: 'nonsense' }] }, 'unknown'],
		['an unknown load', { loadOptions: ['nonsense'] }, 'unknown'],
		['no such locomotion', { locomotion: ['nonsense'] }, 'unknown'],
		['the same locomotion twice', { locomotion: ['hover', 'hover'] }, 'locomotion'],
		[
			'Handling below -6',
			{ size: 12, locomotion: ['water-jet'], mods: mods({ 'reduced-handling': 5 }) },
			'mod-max'
		]
	])('judges %s', (_, input, code) => {
		expect(codes(judge(input), 'error')).toEqual(code ? [code] : []);
	});

	it('warns of a weapon too big for the vehicle, one that a load brings too', () => {
		expect(codes(judge({ size: 1, weapons: [{ id: 'mg-heavy' }] }), 'warning')).toEqual([
			'weapon-size'
		]);
		const load = { size: 1, loadSlots: 1, loadOptions: ['load-stinger'], loads: ['load-stinger'] };
		expect(codes(judge(load), 'warning')).toEqual(['weapon-size']);
	});

	it('takes the least Size from the weapon a campaign one stands in for', () => {
		expect(codes(judge({ size: 2, weapons: [{ id: 'cp-50-caliber' }] }), 'warning')).toEqual([
			'weapon-size'
		]);
	});

	it('gives watercraft no weight limit, for want of figures', () => {
		expect(judge({ locomotion: ['water-jet'] }).weight.limit).toBeUndefined();
		expect(judge({ locomotion: ['hover'] }).weight.limit).toBe(8000);
	});

	it('leaves the Toughness of an aircraft past the table to the GM', () => {
		const big = judge({ size: 16, locomotion: ['jet'] });
		expect(codes(big, 'info')).toContain('aircraft-limit');
		expect(big.derived.toughness).toBe(20);
	});
});

describe("the GM's part", () => {
	const wanted = {
		size: 8,
		mods: mods({ 'artificial-intelligence': 2 }),
		weapons: [{ id: 'cp-50-caliber', linked: 2 }],
		equipment: [{ name: 'Crane', slots: 1 }],
		loadOptions: ['load-rockets', 'load-hellfire']
	};
	const refs = [
		'equipment:Crane:1',
		'vehicle-load:load-rockets',
		'vehicle-mod:artificial-intelligence:2',
		'vehicle-weapon:cp-50-caliber:2'
	];
	const waiting = (ev: ReturnType<typeof judge>) =>
		ev.issues.filter((i) => i.severity === 'approval').map((i) => i.ref);
	const approvals = refs.map((ref) => ({ ref, reason: 'Yes.' }));

	it('waits on AI, Coral Phoenix weapons, loads that bring them, and named equipment', () => {
		const ev = judge(wanted);
		expect(waiting(ev).sort()).toEqual(refs);
		expect(ev.ok).toBe(false);
	});

	it('is settled by approvals, and by nothing less than what was approved', () => {
		expect(judge({ ...wanted, approvals }).ok).toBe(true);
		const more = {
			mods: mods({ 'artificial-intelligence': 3 }),
			equipment: [{ name: 'Crane', slots: 0 }]
		};
		expect(waiting(judge({ ...wanted, ...more, approvals })).sort()).toEqual([
			'equipment:Crane:0',
			'vehicle-mod:artificial-intelligence:3'
		]);
	});

	it('asks again when there are two of the equipment the GM allowed one of', () => {
		const crane = { name: 'Crane', slots: 1 };
		expect(waiting(judge({ ...wanted, equipment: [crane, crane], approvals }))).toEqual([
			'equipment:Crane:1:x2'
		]);
	});

	it("asks no approval of the GM's own design, but still finds its errors", () => {
		expect(judge(wanted, rules, { gmOwned: true }).ok).toBe(true);
		const over = { ...wanted, mods: mods({ toughness: 6 }) };
		expect(judge(over, rules, { gmOwned: true }).ok).toBe(false);
	});

	it('keeps the figures the GM states', () => {
		const ev = judge({
			overrides: [
				{ stat: 'toughness', value: 13, reason: 'House figure' },
				{ stat: 'speedRating', value: 8, reason: 'Tuned' }
			]
		});
		expect(ev.derived).toMatchObject({ toughness: 13, speedRating: 8, mph: 100 });
		expect(codes(ev, 'info').filter((c) => c === 'override')).toHaveLength(2);
	});
});

describe('other figures', () => {
	it('works out one of battery weight and charge from the other', () => {
		const b = batteryOf({ lb: 1900 });
		expect(Math.round(b.kwh)).toBe(172);
		expect(Math.round(b.cubicFeet)).toBe(18);
		expect(batteryOf({ kwh: b.kwh }).lb).toBeCloseTo(1900, 6);
	});

	it('reads speeds and their penalties (SFC p. 164, SWADE p. 106)', () => {
		expect([1, 5, 6, 10, 20].map(mphOf)).toEqual([4, 40, 60, 160, 2500]);
		expect([40, 60, 120, 240, 800, 1600].map(speedPenalty)).toEqual([0, 1, 2, 4, 6, 8]);
	});

	it('changes Wounds, crew, energy and Toughness with the negative qualities', () => {
		const ev = judge({
			size: 7,
			mods: mods({ fragile: 1, 'reduced-crew': 1, inefficient: 1, 'energy-pod': 1, battered: 2 })
		});
		expect(ev.derived).toMatchObject({ wounds: 3, places: 1, energyDays: 7.5, toughness: 6 });
	});

	it('swims at its own speed when Amphibious', () => {
		expect(judge({ mods: mods({ amphibious: 2 }) }).derived.afloat).toEqual({
			speedRating: 3,
			mph: 16
		});
	});
});

describe('the printed profile', () => {
	const print = (input: Partial<VehicleInput>) => {
		const d = doc(input);
		return vehicleProfile(d, evaluateVehicle(d, rules), rules);
	};
	const row = (p: ReturnType<typeof print>) => p.row.map((c) => c.value);

	it('prints the helicopter as its paper does', () => {
		const p = print(helicopter({ maker: 'Test Works' }));
		expect(row(p)).toEqual([
			'8 (Huge)',
			'+1',
			'160 mph (Speed Rating 10)',
			'16 (2)',
			'5',
			'3+6',
			'24 (2 for loads)',
			'50',
			'Not for sale'
		]);
		expect(p.notes).toEqual([
			'Aircraft, VTOL',
			'AM/ECM',
			'AV System',
			'Artificial Intelligence (d10)',
			'Safety Harnesses',
			'Stabilizer',
			'Stealth System',
			'UHF radio'
		]);
		expect(p.attacks).toBe('+4 to hit for Scale. At its Top Speed of 160 mph, attackers take -2.');
		expect(p.advanced).toEqual([
			'Stealth System',
			'Handling',
			'Increased Speed',
			'Artificial Intelligence',
			'Armor'
		]);
		expect(p.weapons.filter((w) => !w.load).map((w) => w.damage)).toEqual(['2d10+1', '2d8+1']);
		expect(p.weapons.filter((w) => w.load).map((w) => w.name)).toEqual([
			'70mm rockets, guided',
			'70mm rockets, unguided',
			'70mm rockets, against infantry',
			'Hellfire missiles'
		]);
	});

	it('prints the carrier as its paper does', () => {
		const p = print(carrier());
		expect(row(p)).toEqual([
			'7 (Large)',
			'0',
			'60 mph (Speed Rating 6)',
			'25 (10)',
			'4',
			'2+9',
			'21 (2 for loads)',
			'14',
			'Not for sale'
		]);
		expect(p.notes).toEqual([
			'Wheeled',
			'AV System',
			'Four-Wheel Drive',
			'Heavy Armor',
			'Safety Harnesses',
			'Stabilizer',
			'Two drones and launcher',
			'VHF radio'
		]);
		expect(p.attacks).toBe('+2 to hit for Scale. At its Top Speed of 60 mph, attackers take -1.');
		expect(p.weapons).toEqual([
			expect.objectContaining({ damage: '2d10+1', ap: '4', rof: '3', ammunition: '200' }),
			expect.objectContaining({ damage: '4d8+1 MBT', ap: '—', rof: '3', ammunition: '24' }),
			expect.objectContaining({ damage: '3d8+1', ap: '5', ammunition: 'Shared' })
		]);
		expect(p.weapons.map((w) => w.notes[0])).toEqual(['HW', 'Not HW', 'HW']);
	});

	/** A weapons table as its paper has it: name, range, damage, AP, RoF, ammunition, notes. */
	const table = (p: ReturnType<typeof print>) =>
		p.weapons.map((w) =>
			[w.name, w.range, w.damage, w.ap, w.rof, w.ammunition, w.notes.join('. ')].join(' | ')
		);
	const FIFTY =
		'.50-caliber machine gun (Coral Phoenix) | 50/100/200 | 2d10+1 | 4 | 3 | 200 | HW. ';

	it('has every weapon row of the helicopter paper', () => {
		const loadOptions = ['load-grenade-launcher', 'load-rockets', 'load-hellfire', 'load-stinger'];
		expect(table(print(helicopter({ loadOptions })))).toEqual([
			FIFTY + 'Turret, chin',
			'7.62mm minigun | 30/60/120 | 2d8+1 | 2 | 5 | 2,000 | Not HW. Pintle Mount, one door. Minimum RoF 3',
			'Automatic grenade launcher, infantry | 30/60/120 | 4d8+1 MBT | — | 3 | 24 | Not HW',
			'Automatic grenade launcher, vehicle, top attack | 30/60/120 | 3d8+1 | 5 | 3 | Shared | HW',
			'70mm rockets, guided | 150/300/600 | 5d8 | 6 | Lock | 8 | HW. Guided. Minimum range 45',
			'70mm rockets, unguided | 75/150/300 | 5d8 | 6 | 2 | Shared | HW. No lock',
			'70mm rockets, against infantry | As fired | 5d6 LBT | — | As fired | Shared | Not HW',
			'Hellfire missiles | 150/300/600 | 5d10 MBT | 40 | Lock | 4 | HW. Guided',
			'Stinger missiles | 100/200/400 | 4d8 SBT | 6 | Lock | 8 | HW. Guided. Aircraft only'
		]);
	});

	it("has every figure of the player's version of the carrier", () => {
		const base = second();
		const p = print({
			...base,
			equipment: [],
			weapons: [
				...CARRIER_GUNS,
				{ id: 'cp-70mm-rocket-vertical', mount: 'fixed' },
				{ id: 'cp-2022-drones', mount: 'fixed' }
			]
		});
		expect(row(p)).toEqual([
			'7 (Large)',
			'-1',
			'60 mph (Speed Rating 6)',
			'25 (10)',
			'4',
			'2+9',
			'21',
			'14',
			'Not for sale'
		]);
		expect(p.slots).toMatchObject({ used: 21, total: 21 });
		expect(p.notes).toEqual([
			'Wheeled',
			'AV System',
			'Four-Wheel Drive',
			'Heavy Armor',
			'Safety Harnesses',
			'Sealed',
			'Stabilizer',
			'Targeting System',
			'VHF radio'
		]);
		expect(table(p)).toEqual([
			FIFTY + 'Remote Weapon Station',
			'Automatic grenade launcher, infantry | 30/60/120 | 4d8+1 MBT | — | 3 | 24 | Not HW. Remote Weapon Station',
			'Automatic grenade launcher, vehicle, top attack | 30/60/120 | 3d8+1 | 5 | 3 | Shared | HW',
			'70mm rockets, vertical launch, against vehicles | 150/300/600 | 5d8 | 6 | Lock | 8 | HW. Guided. Minimum range 45. Fixed',
			'70mm rockets, vertical launch, against infantry | 150/300/600 | 5d6 LBT | — | Lock | Shared | Not HW. Guided. Minimum range 45',
			'2022 drones | 20 miles | 3d8+1 MBT | 5 | 1 | 2 | Not HW. Each dives on its target, once. 60 mph, 4 hours, thermal camera. Fixed'
		]);
	});

	it('adds the bonus of linked weapons, three counting as two', () => {
		const damage = (linked: number) =>
			print({ weapons: [{ id: 'mg-medium', linked }] }).weapons[0]!.damage;
		expect([1, 2, 3, 4].map(damage)).toEqual(['2d8+1', '2d8+3', '2d8+3', '2d8+5']);
	});

	it('writes Markdown and plain text with the slot table', () => {
		const md = vehicleMarkdown(print(helicopter({ maker: 'Test Works' })));
		expect(md).toContain('| Armor (reduced) | 1 | 1 | 1 | 0 |');
		expect(md).toContain('| **Total** |  |  | 38 | 24 of 24 |');
		expect(md).toContain('Parts come only from Test Works');
	});

	it('writes plain text with no marks of a table', () => {
		const text = vehicleText(print(helicopter({ maker: 'Test Works' })));
		expect(text).not.toMatch(/[|*#]|---/);
		expect(text).toContain('Size 8 (Huge); Handling +1; Top Speed 160 mph (Speed Rating 10)');
		expect(text).toContain('Armor (reduced): 0 of 1');
		expect(text).toContain('Total: 24 of 24 slots, 38 at full cost');
	});
});

describe('the weight and range worksheet', () => {
	const sheet = (input: Partial<VehicleInput>) => {
		const d = doc(input);
		return vehicleWorksheet(d, evaluateVehicle(d, rules));
	};
	const ranges = (w: ReturnType<typeof sheet>) =>
		w?.ranges.map((r) => Object.values(r).join(' | '));

	it("shows the helicopter's as its paper has them", () => {
		const w = sheet(helicopter());
		expect(w?.weights.slice(-2)).toEqual([
			{ item: 'Batteries, 172 kWh', lb: '1,900 lb' },
			{ item: 'Fuel, 400 gallons', lb: '2,800 lb' }
		]);
		expect(w).toMatchObject({
			total: '18,967 lb',
			limit: { size: 8, lb: '24,000 lb', left: '5,033 lb', over: false }
		});
		expect(ranges(w)).toEqual([
			'Range | 5 hours 40 minutes | 910 miles',
			'Range on fuel alone | 5 hours 35 minutes | 890 miles',
			'Range on the battery alone | 8 minutes | 20 miles'
		]);
	});

	it("shows both carriers' as their papers have them", () => {
		const a = sheet(carrier());
		expect(a).toMatchObject({ total: '31,625 lb', limit: { lb: '32,000 lb', left: '375 lb' } });
		expect(a?.weights.at(-1)).toEqual({ item: 'Fuel, 125 gallons', lb: '875 lb' });
		expect(ranges(a)).toEqual([
			'Range on roads | 5 days | 750 miles',
			'Range across country | 5 days | 350 miles'
		]);
		const b = sheet(second());
		expect(b).toMatchObject({ total: '31,681 lb', limit: { left: '319 lb' } });
		expect(b?.weights.at(-1)?.lb).toBe('1,981 lb');
		expect(ranges(b)).toEqual([
			'Range on roads | 11.3 days | 1,700 miles',
			'Range across country | 11.3 days | 790 miles'
		]);
	});

	it('says by how much a design is over, and gives watercraft no limit', () => {
		const weights = [{ item: 'Hull', lb: 8000.6 }];
		expect(sheet({ weights })?.limit).toMatchObject({ left: '1 lb', over: true });
		// What rounds to the limit is within it, there and in the warning.
		const near = { weights: [{ item: 'Hull', lb: 8000.4 }] };
		expect(sheet(near)?.limit).toMatchObject({ left: '0 lb', over: false });
		expect(codes(judge(near), 'warning')).toEqual([]);
		expect(sheet({ locomotion: ['water-jet'], weights })?.limit).toBeUndefined();
	});

	it('is nothing until something is entered, and gives no range from half the figures', () => {
		expect(sheet({})).toBeUndefined();
		const day = {
			by: 'day',
			gallons: 50,
			gallonsPerDay: 0,
			roadMiles: 0,
			countryMiles: 0
		} as const;
		expect(sheet({ power: day })).toMatchObject({ total: '350 lb', ranges: [] });
		const energy = { by: 'energy', gallons: 0, battery: { kwh: 20 }, cruiseKw: 0 } as const;
		expect(sheet({ power: energy })?.ranges).toEqual([]);
		// With one source of energy there is one range.
		expect(ranges(sheet({ power: { ...energy, cruiseKw: 10, mph: 30 } }))).toEqual([
			'Range | 1 hour 50 minutes | 55 miles'
		]);
	});

	it('is no part of the profile that goes to every player', () => {
		const d = doc(helicopter());
		const p = vehicleProfile(d, evaluateVehicle(d, rules), rules);
		for (const s of [JSON.stringify(p), vehicleText(p), vehicleMarkdown(p)])
			expect(s).not.toMatch(/18,?967|\blb\b|gallon|kWh|910/);
	});
});

describe('comparing two designs', () => {
	const side = (input: Partial<VehicleInput>) => {
		const d = doc(input);
		return { doc: d, ev: evaluateVehicle(d, rules) };
	};
	const c = compareVehicles(side(carrier()), side(second()), rules);

	it('puts what differs first', () => {
		for (const list of [c.figures, c.slots]) {
			const differs = list.map((r) => r.differs);
			expect(differs).toEqual([...differs].sort((a, b) => Number(b) - Number(a)));
		}
		expect(c.figures.filter((r) => r.differs).map((r) => r.label)).toEqual([
			'Handling',
			'Mods',
			'Weight',
			'Days of driving',
			'Range on roads',
			'Range across country',
			'Fuel'
		]);
	});

	it('shows the slots of each, and a dash for what one does not have', () => {
		const slot = (label: string) => c.slots.find((r) => r.label === label);
		expect(slot('Load slots')).toMatchObject({ a: '2 (taken 2)', b: '—' });
		expect(slot('Sealed')).toMatchObject({ a: '—', b: '2' });
		expect(slot('Reduced Handling')).toMatchObject({ a: '—', b: '-2' });
		expect(slot('Armor')).toMatchObject({ a: '2 (taken 5)', b: '2 (taken 5)', differs: false });
	});

	it('leaves out weight, fuel and range when told to, and nothing else', () => {
		const less = compareVehicles(side(carrier()), side(second()), rules, { worksheet: false });
		expect(less.slots).toEqual(c.slots);
		const labels = (x: typeof c) => x.figures.map((r) => r.label);
		expect(labels(c).filter((l) => !labels(less).includes(l))).toEqual([
			'Weight',
			'Days of driving',
			'Range on roads',
			'Range across country',
			'Fuel'
		]);
	});

	it('finds nothing between a design and itself', () => {
		const same = compareVehicles(side(helicopter()), side(helicopter()), rules);
		expect([...same.figures, ...same.slots].filter((r) => r.differs)).toEqual([]);
	});
});

describe("the SFC's stock vehicles (pp. 172-176), by its own rules alone", () => {
	/** Weapons the campaign does not have. They are for these tests, and nowhere in the app. */
	const extra = (id: string, slots: number) =>
		({
			...rules.get('vehicle-weapon', 'mg-light')!,
			id,
			name: id,
			slots,
			minSize: 1
		}) as CompiledItem;
	const book = new Rules({
		...rules.ruleset,
		settings: { ...rules.ruleset.settings, aircraftLimit: false },
		items: [
			...rules.ruleset.items.map((i) => {
				if (i.kind !== 'vehicle-weapon') return i;
				const own = { ...i };
				delete own.replacedBy;
				return own;
			}),
			extra('t-gatling', 1),
			extra('t-light', 1),
			extra('t-medium', 3),
			extra('t-heavy', 5),
			extra('t-super-cannon', 8)
		]
	});

	type Gun = [id: string, linked?: number, reloads?: number];
	type Stock = [
		name: string,
		size: number,
		moves: string,
		m: Mods,
		guns: Gun[],
		/** Slots and those free, Toughness, Handling, Speed Rating. */
		expected: [string, string, number, number]
	];
	const stock: Stock[] = [
		[
			'Hover Bike',
			1,
			'hover',
			{ 'exposed-crew': 1, fragile: 1, handling: 2, 'increased-speed': 5, toughness: 2, unsafe: 1 },
			[],
			['3 (0)', '7', 3, 11]
		],
		[
			'Hover Limousine',
			5,
			'hover',
			{ armor: 1, 'crew-seating': 1, 'increased-speed': 2, 'luxury-features': 1 },
			[],
			['15 (0)', '12 (2)', 0, 8]
		],
		['Hover Truck', 6, 'hover', { 'increased-speed': 3, toughness: 4 }, [], ['18 (5)', '14', 0, 9]],
		[
			'Mini Sub',
			3,
			'water-prop',
			{ armor: 2, scanner: 1, sealed: 1, toughness: 4 },
			[],
			['9 (0)', '13 (4)', 1, 3]
		],
		[
			'VTOL Sports Car',
			4,
			'vtol',
			{ fragile: 1, handling: 1, 'increased-speed': 4, toughness: 2 },
			[],
			['12 (2)', '12', 1, 12]
		],
		[
			'Combat Hover Cycle',
			2,
			'hover',
			{
				armor: 1,
				'exposed-crew': 1,
				fragile: 1,
				handling: 1,
				'increased-speed': 5,
				'targeting-system': 1,
				toughness: 3,
				unsafe: 1
			},
			[['t-gatling']],
			['6 (0)', '10 (2)', 2, 11]
		],
		[
			'Hover Skiff',
			3,
			'hover',
			{ armor: 2, 'exposed-crew': 1, 'increased-speed': 3, scanner: 1, 'targeting-system': 1 },
			[['t-gatling']],
			['9 (0)', '9 (4)', 1, 9]
		],
		[
			'Hover Jeep',
			4,
			'hover',
			{
				armor: 4,
				'emp-shielding': 1,
				'exposed-crew': 1,
				'increased-speed': 2,
				'targeting-system': 1,
				toughness: 2
			},
			[['t-gatling']],
			['12 (0)', '20 (8)', 0, 8]
		],
		[
			'Main Battle Tank',
			8,
			'tracked',
			{
				'am-ecm': 1,
				armor: 11,
				'emp-shielding': 1,
				'reduced-handling': 1,
				'targeting-system': 1,
				toughness: 5
			},
			[['t-gatling'], ['cannon-heavy']],
			['24 (0)', '42 (22)', -2, 4]
		],
		[
			'Patrol Boat',
			8,
			'water-jet',
			{ armor: 4, 'crew-seating': 1, 'increased-speed': 1, scanner: 1, 'sloped-armor': 1 },
			[['autocannon-medium'], ['minigun'], ['minigun']],
			['24 (3)', '23 (8)', -1, 6]
		],
		[
			'Naval Destroyer',
			12,
			'water-jet',
			{ 'am-ecm': 1, armor: 20, scanner: 1, 'sloped-armor': 1, 'targeting-system': 1 },
			[
				['t-heavy', 2],
				['t-heavy', 2],
				['missile-heavy', 1, 3],
				['missile-light', 1, 2]
			],
			['48 (0)', '60 (40)', -2, 5]
		],
		[
			'Battleship',
			16,
			'water-jet',
			{
				'am-ecm': 1,
				armor: 24,
				'crew-seating': 1,
				'reduced-handling': 2,
				scanner: 1,
				'targeting-system': 1
			},
			[
				['t-super-cannon', 2],
				['t-super-cannon', 2],
				['t-gatling', 4],
				['t-gatling', 4],
				['t-gatling', 4],
				['missile-heavy', 1, 2]
			],
			['64 (0)', '68 (48)', -4, 5]
		],
		[
			'VTOL Patrol Craft',
			6,
			'vtol',
			{ armor: 3, handling: 1, 'increased-speed': 2, 'targeting-system': 1 },
			[
				['t-light', 2],
				['missile-light', 1, 2]
			],
			['18 (0)', '16 (6)', 1, 10]
		],
		// The book's own figures for the rest do not add up; these are what its rules give.
		[
			'Exploration Rover, printed 9 (0)',
			3,
			'wheeled',
			{
				amphibious: 1,
				'four-wheel-drive': 1,
				'increased-speed': 1,
				'rough-ride': 1,
				sealed: 1,
				toughness: 2
			},
			[],
			['9 (2)', '7', 1, 6]
		],
		[
			'Exploration Crawler, printed 24 (0) and 24 (2)',
			8,
			'tracked',
			{
				amphibious: 1,
				armor: 2,
				hangar: 1,
				'increased-speed': 1,
				'professional-bay': 1,
				scanner: 1,
				sealed: 1,
				toughness: 2
			},
			[],
			['24 (2)', '21 (4)', -1, 5]
		],
		[
			'Wheeled APC, printed 15 (0)',
			5,
			'wheeled',
			{
				armor: 4,
				'emp-shielding': 1,
				'four-wheel-drive': 1,
				'increased-speed': 1,
				'passenger-pod': 1,
				'rough-ride': 1,
				sealed: 1,
				stabilizer: 1
			},
			[['cannon-medium']],
			['15 (-1)', '18 (8)', 0, 6]
		],
		[
			'Hover Tank, printed 24 (1)',
			8,
			'hover',
			{
				'am-ecm': 1,
				armor: 5,
				'emp-shielding': 1,
				sealed: 1,
				scanner: 1,
				'sloped-armor': 1,
				'targeting-system': 1,
				toughness: 4
			},
			[['t-gatling'], ['t-medium']],
			['24 (0)', '29 (10)', -1, 6]
		]
	];

	it.each(stock)('%s', (name, size, moves, m, guns, expected) => {
		const ev = judge(
			{
				name,
				size,
				locomotion: [moves],
				mods: mods(m),
				weapons: guns.map(([id, linked = 1, reloads = 0]) => ({ id, linked, reloads }))
			},
			book
		);
		const d = ev.derived;
		expect([
			`${ev.slots.total} (${ev.slots.free})`,
			vehicleToughness(d),
			d.handling,
			d.speedRating
		]).toEqual(expected);
		expect(codes(ev, 'error')).toEqual(ev.slots.free < 0 ? ['over-slots'] : []);
	});
});
