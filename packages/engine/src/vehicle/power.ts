/**
 * Weight and range. The SFC measures fuel only in days, so these are the house figures of the two
 * designs made in December 2026. The app adds up; it makes up no weight.
 */
import type { Battery, VehicleDoc, VehiclePower } from './vehicle.ts';

const LB_PER_KG = 2.20462;
/** Diesel or biodiesel. */
export const FUEL_LB_PER_GALLON = 7;
/** Batteries are of the kind made in 2022 (GM ruling, 28 December 2026). */
const WH_PER_KG = 200;
const WH_PER_LITER = 330;
const LITERS_PER_CUBIC_FOOT = 28.3168;
/** Energy in a gallon of diesel, and what turbines make of it. */
const KWH_PER_GALLON = 37;
const TURBINE = 0.45;
/** The share of a battery's charge that can be used. */
const USABLE = 0.9;

export function batteryOf(b: Battery): { lb: number; kwh: number; cubicFeet: number } {
	const kwhPerLb = WH_PER_KG / 1000 / LB_PER_KG;
	const kwh = 'kwh' in b ? b.kwh : b.lb * kwhPerLb;
	return {
		kwh,
		lb: 'lb' in b ? b.lb : b.kwh / kwhPerLb,
		cubicFeet: (kwh * 1000) / WH_PER_LITER / LITERS_PER_CUBIC_FOOT
	};
}

export interface Leg {
	hours: number;
	miles: number;
}
export type VehicleRange =
	| { by: 'day'; days: number; roadMiles: number; countryMiles: number }
	| { by: 'energy'; mph: number; both: Leg; fuel: Leg; battery: Leg };

/** How far it goes on what it carries, with no reserve; none until its use of fuel is known. */
export function rangeOf(power: VehiclePower, topMph: number): VehicleRange | undefined {
	if (power.by === 'day') {
		if (!power.gallonsPerDay) return undefined;
		const days = power.gallons / power.gallonsPerDay;
		return {
			by: 'day',
			days,
			roadMiles: days * power.roadMiles,
			countryMiles: days * power.countryMiles
		};
	}
	if (!power.cruiseKw) return undefined;
	const mph = power.mph ?? topMph;
	const leg = (kwh: number): Leg => {
		const hours = kwh / power.cruiseKw;
		return { hours, miles: hours * mph };
	};
	const fuel = power.gallons * KWH_PER_GALLON * TURBINE;
	const battery = power.battery ? batteryOf(power.battery).kwh * USABLE : 0;
	return { by: 'energy', mph, both: leg(fuel + battery), fuel: leg(fuel), battery: leg(battery) };
}

/** Gallons a day for a new ground vehicle, in proportion to the ordinary Stryker's 30 at 38,000 lb. */
export const suggestedGallonsPerDay = (lb: number): number => (30 * lb) / 38000;

export interface WeightLine {
	item: string;
	lb: number;
	/** Worked out from the fuel or battery, not typed in. */
	derived?: boolean;
}

export function weightLines(doc: Pick<VehicleDoc, 'weights' | 'power'>): WeightLine[] {
	const lines: WeightLine[] = doc.weights.map((w) => ({ ...w }));
	const p = doc.power;
	if (p?.by === 'energy' && p.battery) {
		const b = batteryOf(p.battery);
		lines.push({ item: `Batteries, ${Math.round(b.kwh)} kWh`, lb: b.lb, derived: true });
	}
	if (p?.gallons)
		lines.push({
			item: `Fuel, ${p.gallons} gallons`,
			lb: p.gallons * FUEL_LB_PER_GALLON,
			derived: true
		});
	return lines;
}
