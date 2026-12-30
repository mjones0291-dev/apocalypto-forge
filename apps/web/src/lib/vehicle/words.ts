import type { VehicleArea } from '@sw-char/data';

export const AREA_NAMES: Record<VehicleArea, string> = {
	stealth: 'Stealth',
	'flight-controls': 'Flight or driving controls',
	propulsion: 'Propulsion and drivetrain',
	ai: 'Artificial intelligence',
	armor: 'Armor',
	toughness: 'Toughness'
};
export const AREAS = Object.keys(AREA_NAMES) as VehicleArea[];
export const areaList = (areas: readonly VehicleArea[]) =>
	areas.map((a) => AREA_NAMES[a]).join(', ');

export const MOUNT_NAMES = {
	turret: 'Turret',
	pintle: 'Pintle mount',
	remote: 'Remote weapon station',
	fixed: 'Fixed (half slots)'
} as const;

export const SIZES = Array.from({ length: 20 }, (_, i) => i + 1);

/** A number from a field, to two decimals; empty or unreadable is 0, and shows as empty. */
export function amount(e: Event & { currentTarget: HTMLInputElement }, max: number) {
	const n = Math.round(Number(e.currentTarget.value) * 100) / 100;
	const held = Math.min(max, Math.max(0, Number.isFinite(n) ? n : 0));
	e.currentTarget.value = held ? String(held) : '';
	return held;
}

/** A whole number from a field, held to its limits; empty or unreadable is the least. */
export function whole(e: Event & { currentTarget: HTMLInputElement }, min: number, max: number) {
	const n = Math.round(Number(e.currentTarget.value));
	const held = Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));
	e.currentTarget.value = String(held);
	return held;
}
