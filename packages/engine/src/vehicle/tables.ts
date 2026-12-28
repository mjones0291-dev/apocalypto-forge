/** Lookups the vehicle rules need. "Guide" is the SWADE Vehicle Guide. */

/** Speed Rating 1 to 20 in miles an hour (SFC p. 164). */
const MPH = [
	4, 8, 16, 25, 40, 60, 80, 100, 120, 160, 200, 250, 400, 600, 800, 1000, 1200, 1600, 2000, 2500
];
export const mphOf = (rating: number): number =>
	MPH[Math.min(Math.max(rating, 1), MPH.length) - 1]!;

/** What an attacker takes off for a target's speed (SWADE p. 106); Mach 1 is about 767 mph. */
const FAST: [mph: number, penalty: number][] = [
	[1534, 8],
	[767, 6],
	[240, 4],
	[120, 2],
	[60, 1]
];
export const speedPenalty = (mph: number): number => FAST.find(([least]) => mph >= least)?.[1] ?? 0;

export interface AircraftLimit {
	/** Toughness with Armor in it. */
	total: number;
	armor: number;
}
/** The most a crewed aircraft may have, Size 1 to 15: the Guide's modern military ones (p. 18). */
const AIRCRAFT: [total: number, armor: number][] = [
	[7, 1],
	[8, 1],
	[9, 1],
	[11, 2],
	[12, 2],
	[15, 4],
	[16, 4],
	[18, 4],
	[19, 4],
	[20, 4],
	[21, 4],
	[21, 3],
	[22, 3],
	[23, 3],
	[24, 3]
];
export function aircraftLimit(size: number): AircraftLimit | undefined {
	const row = AIRCRAFT[size - 1];
	return row && { total: row[0], armor: row[1] };
}

/** The greatest weight for a Size, in pounds: aircraft (Guide p. 18), ground vehicles (p. 11). */
const AIR_LB = [
	500, 1000, 1500, 2000, 4000, 8000, 16000, 24000, 32000, 48000, 64000, 128000, 250000, 500000,
	1000000
];
const GROUND_LB = [
	500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 128000, 250000, 500000, 1000000, 2000000,
	4000000
];
export const weightLimit = (size: number, on: 'air' | 'ground'): number | undefined =>
	(on === 'air' ? AIR_LB : GROUND_LB)[size - 1];

/** An empty Mod slot is cargo space (SFC p. 166). */
export const CUBIC_FEET_PER_SLOT = 125;
