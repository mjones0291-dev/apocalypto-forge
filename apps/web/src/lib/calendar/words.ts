import { dayText, timeText } from '@sw-char/engine';
import type { Now } from '#lib/server/calendar.ts';

const SUN = {
	day: 'Daylight',
	civil: 'Twilight',
	nautical: 'Dark, some light on the horizon',
	night: 'Dark'
} as const;
/** "Dark, no moon up". The weather says whether the moon can be seen, where it says anything. */
export function lightText(
	{ sun, moonUp, lit }: Now['light'],
	weather?: { moon?: boolean }
): string {
	if (sun === 'day') return SUN.day;
	if (moonUp && weather?.moon === false) return `${SUN[sun]}, the moon up behind cloud`;
	return `${SUN[sun]}, ${moonUp ? `the moon up, ${lit}% lit` : 'no moon up'}`;
}
/** "5 November 2046, 1703" */
export const whenText = (e: { date: string; time?: string }): string =>
	`${dayText(e.date)}${e.time ? `, ${timeText(e.time)}` : ''}`;
