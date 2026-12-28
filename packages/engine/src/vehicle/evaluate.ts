/** Works out a vehicle design: its Mod slots, its figures, and what is wrong with it. */
import type { VehicleArea } from '@sw-char/data';
import { Report, type Issue } from '../evaluate.ts';
import type { ItemOf, Rules } from '../rules.ts';
import { rangeOf, weightLines, type VehicleRange, type WeightLine } from './power.ts';
import {
	aircraftLimit,
	CUBIC_FEET_PER_SLOT,
	mphOf,
	weightLimit,
	type AircraftLimit
} from './tables.ts';
import type { VehicleDoc, VehicleOverride, VehicleWeaponEntry } from './vehicle.ts';

/** One row of the slot table. */
export interface SlotLine {
	kind: 'locomotion' | 'mod' | 'weapon' | 'equipment' | 'loads';
	id?: string;
	name: string;
	count: number;
	/** Slots each time; absent where the count is not what is multiplied (a weapon and its reloads). */
	each?: number;
	full: number;
	cost: number;
	/** The advanced area that halves it. */
	area?: VehicleArea;
}

export interface VehicleDerived {
	/** "Large": the frame's class. */
	frame: string;
	scale: number;
	aircraft: boolean;
	handling: number;
	speedRating: number;
	mph: number;
	/** Every form of locomotion, the frame's own first. */
	speeds: { id: string; name: string; speedRating: number; mph: number; minMph?: number }[];
	/** Speed in water of an Amphibious vehicle; its Handling is 1 lower there. */
	afloat?: { speedRating: number; mph: number };
	/** Toughness with Armor in it. */
	toughness: number;
	armor: number;
	heavyArmor: boolean;
	wounds: number;
	/** Room for this many, crew and passengers. */
	places: number;
	energyDays: number;
}

export interface VehicleEvaluation {
	slots: {
		total: number;
		used: number;
		/** What is left; below zero when too many are used. */
		free: number;
		/** What the design would use with no area advanced. */
		full: number;
		/** What it would use if the GM granted what is asked for. */
		ifGranted?: number;
	};
	lines: SlotLine[];
	derived: VehicleDerived;
	weight: { lines: WeightLine[]; total: number; limit?: number };
	range?: VehicleRange;
	issues: Issue[];
	/** No errors and nothing waiting on the GM. */
	ok: boolean;
}

export interface VehicleOptions {
	/** The GM's own design needs nobody's approval. Its errors stand. */
	gmOwned?: boolean;
}

type Mod = ItemOf<'vehicle-mod'>;
type Weapon = ItemOf<'vehicle-weapon'>;

/** Half of Size, a fraction rounded up (SFC p. 166), whether it is paid or given back. */
const half = (size: number) => Math.ceil(size / 2);

export function modSlots(slots: Mod['slots'], size: number): number {
	if (slots === 'half') return half(size);
	if (slots === '-half') return -half(size);
	return slots === 'size' ? size : slots;
}

/**
 * An advanced area halves the total for a Mod, not each time it is taken, and rounds down
 * (SFC p. 64). What gives slots back is never halved.
 */
const advancedCost = (full: number) => (full > 0 ? Math.floor(full / 2) : full);

/** The slots and least Size of a weapon, its own or those of the one it stands in for. */
export function weaponMount(w: Weapon, rules: Rules): { slots: number; minSize: number } {
	const from = w.slotsOf ? rules.get('vehicle-weapon', w.slotsOf) : w;
	return { slots: from?.slots ?? 1, minSize: from?.minSize ?? 1 };
}

/** A Fixed mount halves the weapon and not its further loads; each linked barrel adds 1 (SFC pp. 44-45). */
function weaponSlots(e: VehicleWeaponEntry, w: Weapon, rules: Rules): number {
	const { slots } = weaponMount(w, rules);
	return (e.mount === 'fixed' ? Math.ceil(slots / 2) : slots) + e.linked - 1 + e.reloads;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What the frame of a Size is; the schema and the data's tests see that there is always one. */
function frameOf(size: number, rules: Rules): ItemOf<'vehicle-frame'> {
	const f = rules.all('vehicle-frame').find((x) => x.minSize <= size && size <= x.maxSize);
	if (!f) throw new Error(`The ruleset has no vehicle frame of Size ${size}.`);
	return f;
}

/**
 * The same Mod listed twice counts as one, taken so many times, so that an advanced area halves its
 * total. Only a Mod that names something (a bay's skill) has a line for each thing named.
 */
export function gatherMods(doc: VehicleDoc, rules: Rules) {
	const out = new Map<string, { id: string; count: number; text?: string }>();
	for (const { id, count, text } of doc.mods) {
		const named = rules.get('vehicle-mod', id)?.takes ? text : undefined;
		const key = `${id}|${named ?? ''}`;
		const had = out.get(key);
		if (had) had.count += count;
		else out.set(key, { id, count, ...(named ? { text: named } : {}) });
	}
	return [...out.values()];
}

function slotLines(doc: VehicleDoc, rules: Rules, areas: readonly VehicleArea[]): SlotLine[] {
	const lines: SlotLine[] = [];
	for (const id of doc.locomotion.slice(1)) {
		const each = half(doc.size);
		const name = `Second locomotion: ${rules.name('locomotion', id)}`;
		lines.push({ kind: 'locomotion', id, name, count: 1, each, full: each, cost: each });
	}
	for (const m of gatherMods(doc, rules)) {
		const item = rules.get('vehicle-mod', m.id);
		if (!item) continue;
		const each = modSlots(item.slots, doc.size);
		const full = each * m.count;
		const area = item.area && areas.includes(item.area) ? item.area : undefined;
		lines.push({
			kind: 'mod',
			id: m.id,
			name: m.text ? `${item.name} (${m.text})` : item.name,
			count: m.count,
			each,
			full,
			cost: area ? advancedCost(full) : full,
			...(area ? { area } : {})
		});
	}
	for (const e of doc.weapons) {
		const w = rules.get('vehicle-weapon', e.id);
		if (!w) continue;
		const full = weaponSlots(e, w, rules);
		lines.push({ kind: 'weapon', id: e.id, name: w.name, count: e.linked, full, cost: full });
	}
	for (const e of doc.equipment)
		lines.push({
			kind: 'equipment',
			name: e.name,
			count: 1,
			each: e.slots,
			full: e.slots,
			cost: e.slots
		});
	if (doc.loadSlots) {
		const n = doc.loadSlots;
		lines.push({ kind: 'loads', name: 'Load slots', count: n, each: 1, full: n, cost: n });
	}
	return lines;
}

const total = (lines: SlotLine[], what: 'full' | 'cost') => lines.reduce((n, l) => n + l[what], 0);

export function evaluateVehicle(
	doc: VehicleDoc,
	rules: Rules,
	opts: VehicleOptions = {}
): VehicleEvaluation {
	const report = new Report();
	const frame = frameOf(doc.size, rules);
	const taken = (id: string) => doc.mods.reduce((n, m) => n + (m.id === id ? m.count : 0), 0);

	const lines = slotLines(doc, rules, doc.advanced);
	const used = total(lines, 'cost');
	const slotsTotal = doc.size * frame.slotsPerSize;
	const asked = doc.advancedAsked;
	const ifGranted = asked ? total(slotLines(doc, rules, asked), 'cost') : undefined;
	const slots = {
		total: slotsTotal,
		used,
		free: slotsTotal - used,
		full: total(lines, 'full'),
		...(ifGranted !== undefined ? { ifGranted } : {})
	};

	const derived = deriveVehicle(doc, rules, frame, taken, report);
	checkMods(doc, rules, frame, taken, report);
	checkWeapons(doc, rules, report);
	checkLoads(doc, rules, taken, report);

	// The approval is of the thing as the GM saw it: its slots, and how many there are.
	const things = new Map<string, { name: string; slots: number; n: number }>();
	for (const { name, slots: each } of doc.equipment) {
		const key = `equipment:${name}:${each}`;
		things.set(key, { name, slots: each, n: (things.get(key)?.n ?? 0) + 1 });
	}
	for (const [key, e] of things) {
		const many = e.n > 1 ? `, ${e.n} of them,` : '';
		report.add(
			'approval',
			'equipment',
			`${e.name} (${plural(e.slots, 'slot')})${many} is on no table.`,
			{
				ref: e.n > 1 ? `${key}:x${e.n}` : key
			}
		);
	}

	const { operators, passengers } = doc.crew;
	if (taken('drone') && operators)
		report.add('error', 'crew-places', 'A Drone has no crew aboard.');
	else if (operators + passengers > derived.places)
		report.add(
			'error',
			'crew-places',
			`It has ${plural(derived.places, 'place')}, not enough for ${operators}+${passengers}.`
		);

	if (slots.free < 0)
		report.add(
			'error',
			'over-slots',
			`It uses ${used} of ${slotsTotal} Mod slots` +
				(ifGranted !== undefined && ifGranted !== used
					? `, or ${ifGranted} if the GM grants the advanced areas asked for.`
					: '.')
		);
	else if (slots.free > 0)
		report.add(
			'info',
			'free-slots',
			`${plural(slots.free, 'slot')} unused: ${slots.free * CUBIC_FEET_PER_SLOT} cubic feet of cargo.`
		);
	if (asked) report.add('info', 'advanced-asked', 'Advanced areas are asked for: the GM decides.');

	const weights = weightLines(doc);
	const limit = limitFor(doc, rules, derived);
	const weight = {
		lines: weights,
		total: weights.reduce((n, w) => n + w.lb, 0),
		...(limit !== undefined ? { limit } : {})
	};
	if (limit !== undefined && Math.round(weight.total) > limit)
		report.add(
			'warning',
			'overweight',
			`It weighs ${Math.round(weight.total).toLocaleString('en-US')} lb. The Vehicle Guide's Size ${doc.size} goes up to ${limit.toLocaleString('en-US')} lb.`
		);

	const approved = new Map(doc.approvals.map((a) => [a.ref, a.reason]));
	const issues = report.issues.map((i): Issue => {
		if (i.severity !== 'approval') return i;
		if (i.ref && approved.has(i.ref))
			return { ...i, severity: 'info', message: `${i.message} Approved: ${approved.get(i.ref)}` };
		return opts.gmOwned ? { ...i, severity: 'info' } : i;
	});
	const range = doc.power && rangeOf(doc.power, derived.mph);
	return {
		slots,
		lines,
		derived,
		weight,
		...(range ? { range } : {}),
		issues,
		ok: !issues.some((i) => i.severity === 'error' || i.severity === 'approval')
	};
}

/** The Guide's weight for its Size. It has other figures for watercraft, which are not here. */
function limitFor(doc: VehicleDoc, rules: Rules, d: VehicleDerived): number | undefined {
	if (d.aircraft) return weightLimit(doc.size, 'air');
	const afloat = doc.locomotion.every((id) => id.startsWith('water-'));
	return afloat || !rules.get('locomotion', doc.locomotion[0]!)
		? undefined
		: weightLimit(doc.size, 'ground');
}

type Taken = (id: string) => number;

function deriveVehicle(
	doc: VehicleDoc,
	rules: Rules,
	frame: ItemOf<'vehicle-frame'>,
	taken: Taken,
	report: Report
): VehicleDerived {
	const forms = [...new Set(doc.locomotion)].flatMap((id) => rules.get('locomotion', id) ?? []);
	for (const id of doc.locomotion)
		if (!rules.get('locomotion', id))
			report.add('error', 'unknown', `The rules have no locomotion "${id}".`, {
				ref: `locomotion:${id}`
			});
	if (new Set(doc.locomotion).size < doc.locomotion.length)
		report.add('error', 'locomotion', 'The same form of locomotion is chosen twice.');

	const kept = (stat: VehicleOverride['stat'], was: number): number => {
		const o = doc.overrides.find((x) => x.stat === stat);
		if (!o) return was;
		report.add('info', 'override', `${NAMES[stat]} is ${o.value} by the GM's word: ${o.reason}`);
		return o.value;
	};

	const aircraft = forms.some((f) => f.aircraft);
	const held = aircraft && rules.setting('aircraftLimit', false);

	let bare = frame.toughness + taken('toughness') - 2 * taken('battered');
	let armor = Math.min(2 * taken('armor'), frame.maxArmor);
	if (held && !taken('drone')) {
		const most: AircraftLimit | undefined = aircraftLimit(doc.size);
		if (!most)
			report.add(
				'info',
				'aircraft-limit',
				`The Vehicle Guide gives no Toughness for an aircraft of Size ${doc.size}: the GM judges.`
			);
		else {
			// Toughness is held to the table without its Armor, apart from the Armor itself.
			const was = `${bare + armor} (${armor})`;
			bare = Math.min(bare, most.total - most.armor);
			armor = Math.min(armor, most.armor);
			const now = `${bare + armor} (${armor})`;
			if (now !== was)
				report.add(
					'info',
					'aircraft-limit',
					`Aircraft are lightly built: Toughness is ${now} and not ${was}. No slots are returned.`
				);
		}
	}
	const armorKept = kept('armor', armor);
	const toughness = kept('toughness', bare + armorKept);

	const more = taken('increased-speed') - taken('reduced-speed');
	const speeds = forms.map((f) => {
		const speedRating = Math.max(1, f.speedRating + more);
		const minMph = f.minMph !== undefined ? { minMph: f.minMph } : {};
		return { id: f.id, name: f.name, speedRating, mph: mphOf(speedRating), ...minMph };
	});
	const speedRating = kept('speedRating', speeds[0]?.speedRating ?? 1);

	const smaller = taken('reduced-crew') && frame.minSize > 1;
	const crew = taken('drone') ? 0 : (smaller ? frameOf(frame.minSize - 1, rules) : frame).crew;
	const afloat = Math.min(taken('amphibious'), 2);

	return {
		frame: frame.name,
		scale: frame.scale,
		aircraft,
		handling: kept(
			'handling',
			Math.max(-6, Math.min(4, frame.handling + taken('handling') - taken('reduced-handling')))
		),
		speedRating,
		mph: mphOf(speedRating),
		speeds,
		...(afloat ? { afloat: { speedRating: 1 + afloat, mph: mphOf(1 + afloat) } } : {}),
		toughness,
		armor: armorKept,
		heavyArmor: armorKept > 0 && doc.size >= 4 && !held,
		wounds: kept('wounds', Math.max(1, frame.wounds - taken('fragile'))),
		places: kept('places', crew * (1 + taken('crew-seating')) + 10 * taken('passenger-pod')),
		energyDays: (frame.energyDays * (1 + 2 * taken('energy-pod'))) / (taken('inefficient') ? 2 : 1)
	};
}

const NAMES: Record<VehicleOverride['stat'], string> = {
	handling: 'Handling',
	speedRating: 'Speed Rating',
	toughness: 'Toughness',
	armor: 'Armor',
	wounds: 'Wounds',
	places: 'Room for crew and passengers'
};

function checkMods(
	doc: VehicleDoc,
	rules: Rules,
	frame: ItemOf<'vehicle-frame'>,
	taken: Taken,
	report: Report
) {
	const ids = [...new Set(doc.mods.map((m) => m.id))];
	const names = (list: string[]) => list.map((x) => rules.name('vehicle-mod', x)).join(' or ');
	for (const id of ids) {
		const ref = `vehicle-mod:${id}`;
		const mod = rules.get('vehicle-mod', id);
		if (!mod) {
			report.add('error', 'unknown', `The rules have no vehicle Mod "${id}".`, { ref });
			continue;
		}
		const n = taken(id);
		if (mod.max !== null && n > mod.max)
			report.add(
				'error',
				'mod-max',
				`${mod.name} may be taken ${mod.max === 1 ? 'once' : `${mod.max} times`} at most.`,
				{ ref }
			);
		if (mod.maxSize !== undefined && doc.size > mod.maxSize)
			report.add('error', 'mod-size', `${mod.name} is for Size ${mod.maxSize} or smaller.`, {
				ref
			});
		if (mod.minSize !== undefined && doc.size < mod.minSize)
			report.add('error', 'mod-size', `${mod.name} is for Size ${mod.minSize} or larger.`, {
				ref
			});
		if (mod.locomotion && !mod.locomotion.some((l) => doc.locomotion.includes(l)))
			report.add(
				'error',
				'mod-locomotion',
				`${mod.name} is only for ${mod.locomotion.map((l) => rules.name('locomotion', l).toLowerCase()).join(' or ')} vehicles.`,
				{ ref }
			);
		for (const other of mod.excludes ?? [])
			if (taken(other))
				report.add(
					'error',
					'mod-excludes',
					`${mod.name} cannot go with ${rules.name('vehicle-mod', other)}.`,
					{ ref }
				);
		if (mod.needsOne && !mod.needsOne.some(taken))
			report.add(
				'error',
				id === 'drone' ? 'drone-control' : 'mod-needs',
				`${mod.name} needs ${names(mod.needsOne)}.`,
				{ ref }
			);
		if (mod.takes && doc.mods.some((m) => m.id === id && !m.text))
			report.add('warning', 'no-choice', `Say what the ${mod.name} is for.`, { ref });
		if (mod.access === 'gm')
			report.add(
				'approval',
				'gm-access',
				`${mod.name}${n > 1 ? `, taken ${n} times,` : ''} needs the GM's agreement.`,
				{ ref: `${ref}:${n}` }
			);
	}
	if (2 * taken('armor') > frame.maxArmor)
		report.add(
			'error',
			'armor-max',
			`A ${frame.name} frame may have ${frame.maxArmor} points of Armor at most.`,
			{ ref: 'vehicle-mod:armor' }
		);
	if (taken('reduced-handling') && frame.handling - taken('reduced-handling') < -6)
		report.add('error', 'mod-max', 'Reduced Handling can bring Handling down to -6 and no lower.', {
			ref: 'vehicle-mod:reduced-handling'
		});
}

function checkWeapons(doc: VehicleDoc, rules: Rules, report: Report) {
	/** All the barrels of each weapon: an approval is for so many. */
	const barrels = new Map<string, number>();
	for (const e of doc.weapons) barrels.set(e.id, (barrels.get(e.id) ?? 0) + e.linked);
	for (const [id, n] of barrels) {
		const ref = `vehicle-weapon:${id}`;
		const w = rules.get('vehicle-weapon', id);
		if (!w) {
			report.add('error', 'unknown', `The rules have no vehicle weapon "${id}".`, { ref });
			continue;
		}
		if (w.replacedBy) {
			const instead = w.replacedBy.map((x) => rules.name('vehicle-weapon', x)).join(' or ');
			report.add('error', 'replaced', `${w.name}: the campaign has its own. Take ${instead}.`, {
				ref
			});
		}
		checkMountSize(w, doc, rules, report);
		if (w.access === 'gm')
			report.add(
				'approval',
				'gm-access',
				`${w.name}${n > 1 ? ` (${n})` : ''} needs the GM's agreement.`,
				{ ref: `${ref}:${n}` }
			);
	}
}

function checkMountSize(w: Weapon, doc: VehicleDoc, rules: Rules, report: Report) {
	const { minSize } = weaponMount(w, rules);
	if (doc.size < minSize)
		report.add(
			'warning',
			'weapon-size',
			`${w.name} is meant for Size ${minSize} or larger. Here it is Snapfire, and firing it sends the vehicle Out of Control.`,
			{ ref: `vehicle-weapon:${w.id}` }
		);
}

function checkLoads(doc: VehicleDoc, rules: Rules, taken: Taken, report: Report) {
	for (const id of new Set([...doc.loadOptions, ...doc.loads])) {
		const ref = `vehicle-load:${id}`;
		const load = rules.get('vehicle-load', id);
		if (!load) {
			report.add('error', 'unknown', `The rules have no load "${id}".`, { ref });
			continue;
		}
		if (!doc.loadOptions.includes(id))
			report.add('error', 'loads', `${load.name} is not among the loads this design can take.`, {
				ref
			});
		else if (load.access === 'gm')
			report.add('approval', 'gm-access', `The load "${load.name}" needs the GM's agreement.`, {
				ref
			});
		if (!doc.loads.includes(id)) continue;
		const weapon = load.weapon && rules.get('vehicle-weapon', load.weapon);
		if (weapon) checkMountSize(weapon, doc, rules, report);
		for (const mod of load.cancels ?? [])
			if (taken(mod))
				report.add(
					'warning',
					'stealth-load',
					`${load.name}: the ${rules.name('vehicle-mod', mod)} does not work while it is aboard.`,
					{ ref }
				);
	}
	if (doc.loads.length > doc.loadSlots)
		report.add(
			'error',
			'loads',
			`${plural(doc.loads.length, 'load')} for ${plural(doc.loadSlots, 'load slot')}.`
		);
}
