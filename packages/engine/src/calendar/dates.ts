/**
 * The campaign's dates and times. They are plain words, "2046-11-05" and "17:03", and never a
 * JavaScript local date, so that the server, the GM's browser and a player's phone agree whatever
 * zone each is in. All arithmetic is done as if in UTC.
 */
export const DAY = 86_400_000;
export const MINUTE = 60_000;
/** What the formulas for the sun and moon are good for. */
export const FIRST_YEAR = 1900;
export const LAST_YEAR = 2199;

export const MONTH_NAMES =
	'January February March April May June July August September October November December'.split(
		' '
	);
export const WEEKDAYS = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');

const two = (n: number) => String(n).padStart(2, '0');
export const dateOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const timeOf = (ms: number): string => new Date(ms).toISOString().slice(11, 16);
/** The moment a date and time would be if its zone were UTC. */
export const wallMs = (date: string, time = '00:00'): number => Date.parse(`${date}T${time}:00Z`);

export function isDate(text: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
	const ms = wallMs(text);
	const year = Number(text.slice(0, 4));
	return !Number.isNaN(ms) && dateOf(ms) === text && year >= FIRST_YEAR && year <= LAST_YEAR;
}
export const isTime = (text: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
export const isMonth = (text: string): boolean => isDate(`${text}-01`);

export const addDays = (date: string, n: number): string => dateOf(wallMs(date) + n * DAY);
export const monthOf = (date: string): string => date.slice(0, 7);
export function addMonths(month: string, n: number): string {
	const at = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
	return `${Math.floor(at / 12)}-${two((at % 12) + 1)}`;
}

/** "Monday, 5 November 2046" */
export const dateText = (date: string): string => `${weekdayOf(date)}, ${dayText(date)}`;
/** "5 November 2046" */
export const dayText = (date: string): string =>
	`${Number(date.slice(8, 10))} ${monthText(monthOf(date))}`;
/** "November 2046" */
export const monthText = (month: string): string =>
	`${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
export const weekdayOf = (date: string): string => WEEKDAYS[new Date(wallMs(date)).getUTCDay()]!;
/** "1703" */
export const timeText = (time: string): string => time.replace(':', '');

/** The weeks of a month, Sunday first, with the days of its neighbors that fill them out. */
export function weeksOf(month: string): string[][] {
	const first = `${month}-01`;
	let day = addDays(first, -new Date(wallMs(first)).getUTCDay());
	const weeks: string[][] = [];
	do {
		weeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)));
		day = addDays(day, 7);
	} while (monthOf(day) === month);
	return weeks;
}
