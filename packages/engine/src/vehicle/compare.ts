/** Two designs side by side, with the rows that differ first. */
import type { Rules } from '../rules.ts';
import type { SlotLine, VehicleEvaluation } from './evaluate.ts';
import { vehicleProfile } from './profile.ts';
import type { VehicleDoc } from './vehicle.ts';
import { vehicleWorksheet } from './worksheet.ts';

export interface CompareRow {
	label: string;
	a: string;
	b: string;
	differs: boolean;
}

export interface Comparison {
	/** The figures, weapons, weight and range. */
	figures: CompareRow[];
	/** The slots each Mod, weapon and load slot takes; "—" where a design has none. */
	slots: CompareRow[];
}

interface Side {
	doc: VehicleDoc;
	ev: VehicleEvaluation;
}

const NONE = '—';
const whole = (n: number) => Math.round(n).toLocaleString('en-US');

/** Rows in order of first appearance, those that differ before those that do not. */
function rows(a: Map<string, string>, b: Map<string, string>): CompareRow[] {
	const all = [...new Set([...a.keys(), ...b.keys()])].map((label): CompareRow => {
		const [x, y] = [a.get(label) ?? NONE, b.get(label) ?? NONE];
		return { label, a: x, b: y, differs: x !== y };
	});
	return [...all.filter((r) => r.differs), ...all.filter((r) => !r.differs)];
}

function figures({ doc, ev }: Side, rules: Rules, worksheet: boolean): Map<string, string> {
	const p = vehicleProfile(doc, ev, rules);
	const out = new Map(p.row.map((c) => [c.label, c.value]));
	const d = ev.derived;
	out.set('Scale', `+${d.scale}`);
	out.set('Heavy Armor', d.heavyArmor ? 'Yes' : 'No');
	out.set('Places', String(d.places));
	out.set('Slots used', `${ev.slots.used} of ${ev.slots.total}`);
	if (!worksheet) return out;
	const w = vehicleWorksheet(doc, ev);
	if (!w) return out;
	if (w.weights.length) out.set('Weight', w.total);
	if (ev.range?.by === 'day') out.set('Days of driving', w.ranges[0]!.time);
	for (const r of w.ranges) out.set(r.label, r.miles);
	if (doc.power) out.set('Fuel', `${whole(doc.power.gallons)} gallons`);
	return out;
}

/** The same weapon on two mounts is one row, with its slots added up. */
function slotMap(lines: SlotLine[]): Map<string, string> {
	const sums = new Map<string, { count: number; cost: number }>();
	for (const l of lines) {
		const s = sums.get(l.name) ?? { count: 0, cost: 0 };
		sums.set(l.name, { count: s.count + l.count, cost: s.cost + l.cost });
	}
	return new Map(
		[...sums].map(([name, s]) => [name, s.count > 1 ? `${s.cost} (taken ${s.count})` : `${s.cost}`])
	);
}

/** Weight, fuel and range are left out where the reader may not see them for both designs. */
export function compareVehicles(
	a: Side,
	b: Side,
	rules: Rules,
	{ worksheet = true } = {}
): Comparison {
	return {
		figures: rows(figures(a, rules, worksheet), figures(b, rules, worksheet)),
		slots: rows(slotMap(a.ev.lines), slotMap(b.ev.lines))
	};
}
