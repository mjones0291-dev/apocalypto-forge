/**
 * Weight and range as they are shown: the same words in the editor, on the page, on the sheet and
 * in a comparison. It is apart from the profile, which every player sees of a shared design.
 */
import type { VehicleEvaluation } from './evaluate.ts';
import { batteryOf } from './power.ts';
import type { VehicleDoc } from './vehicle.ts';

export interface VehicleWorksheet {
	weights: { item: string; lb: string }[];
	total: string;
	/** Set where the Vehicle Guide's weight for the Size is known. */
	limit?: { size: number; lb: string; left: string; over: boolean };
	ranges: { label: string; time: string; miles: string }[];
	/** What the figures rest on. */
	basis: string[];
}

const num = (n: number, digits = 0) => n.toLocaleString('en-US', { maximumFractionDigits: digits });
const pounds = (n: number) => `${num(n)} lb`;

/** Miles to the nearest ten, or five below a hundred, or one below ten: they are no closer. */
function miles(n: number): string {
	const step = n < 10 ? 1 : n < 100 ? 5 : 10;
	return `${num(Math.round(n / step) * step)} miles`;
}

/** Hours to the nearest five minutes; under an hour, to the minute. */
function time(hours: number): string {
	const exact = hours * 60;
	const minutes = exact < 59.5 ? Math.round(exact) : Math.round(exact / 5) * 5;
	const [h, m] = [Math.floor(minutes / 60), minutes % 60];
	const words = (n: number, unit: string) => `${num(n)} ${unit}${n === 1 ? '' : 's'}`;
	return [h ? words(h, 'hour') : '', m || !h ? words(m, 'minute') : ''].filter(Boolean).join(' ');
}

function rangesOf({ power }: VehicleDoc, { range: r }: VehicleEvaluation) {
	if (!r) return [];
	if (r.by === 'day') {
		const days = `${num(r.days, 1)} day${num(r.days, 1) === '1' ? '' : 's'}`;
		return [
			{ label: 'Range on roads', time: days, miles: miles(r.roadMiles) },
			{ label: 'Range across country', time: days, miles: miles(r.countryMiles) }
		];
	}
	const leg = (label: string, l: { hours: number; miles: number }) => ({
		label,
		time: time(l.hours),
		miles: miles(l.miles)
	});
	const out = [leg('Range', r.both)];
	if (r.battery.hours && power?.gallons)
		out.push(leg('Range on fuel alone', r.fuel), leg('Range on the battery alone', r.battery));
	return out;
}

function basisOf({ power: p }: VehicleDoc, { range: r }: VehicleEvaluation): string[] {
	if (!p) return [];
	const out: string[] = [];
	if (r && p.by === 'day')
		out.push(
			`It uses ${num(p.gallonsPerDay, 2)} gallons in a day's travel of ${num(p.roadMiles, 2)} miles on roads or ${num(p.countryMiles, 2)} across country.`
		);
	if (p.by === 'energy') {
		if (r?.by === 'energy')
			out.push(
				`It cruises at ${num(r.mph, 2)} mph on ${num(p.cruiseKw, 2)} kW. A gallon of fuel holds 37 kWh, of which 45% becomes electricity.`
			);
		if (p.battery)
			out.push(
				`90% of the battery's charge can be used, and it takes up ${num(batteryOf(p.battery).cubicFeet)} cubic feet.`
			);
	}
	if (p.gallons) out.push('Fuel weighs 7 lb a gallon.');
	if (r) out.push('The range has no reserve.');
	return out;
}

/** Nothing until its designer has entered a weight, or what its range rests on. */
export function vehicleWorksheet(
	doc: VehicleDoc,
	ev: VehicleEvaluation
): VehicleWorksheet | undefined {
	const { lines, total, limit } = ev.weight;
	if (!lines.length && !ev.range) return undefined;
	const left = limit === undefined ? 0 : limit - Math.round(total);
	return {
		weights: lines.map((l) => ({ item: l.item, lb: pounds(l.lb) })),
		total: pounds(total),
		...(limit === undefined
			? {}
			: {
					limit: {
						size: doc.size,
						lb: pounds(limit),
						left: pounds(Math.abs(left)),
						over: left < 0
					}
				}),
		ranges: rangesOf(doc, ev),
		basis: basisOf(doc, ev)
	};
}
