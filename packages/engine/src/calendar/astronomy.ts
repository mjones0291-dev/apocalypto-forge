/**
 * Astronomical data: where the sun and moon stand, and from that the times of sunrise, sunset,
 * twilight, moonrise and moonset, the moon's phases, and the solstices and equinoxes. The formulas
 * are those of Jean Meeus, Astronomical Algorithms (2nd ed.), chapters 22, 25, 32 and 47, with the
 * smallest terms left off. Against the U.S. Naval Observatory's tables they were good to a minute
 * on 35 days of 2026, 2027, 2046 and 2047, and on single days of 1900, 1950 and 2099. Nothing outside the app is asked.
 */
import { addDays, DAY, dateOf, MINUTE, timeOf, wallMs } from './dates.ts';

/** Where the sun and moon are seen from, and the clock kept there. */
export interface Station {
	name: string;
	/** Degrees, north and east positive. */
	lat: number;
	lon: number;
	/** Hours from UTC in winter: -6 is Central Standard Time. */
	utc: number;
	/** The clock goes forward from the second Sunday of March to the first of November. */
	daylight: boolean;
}

// ---- the clock there ----------------------------------------------------------------

const HOUR = 60 * MINUTE;
const sunday = (year: number, month: number, nth: number): number => {
	const first = Date.UTC(year, month - 1, 1);
	return first + (((7 - new Date(first).getUTCDay()) % 7) + 7 * (nth - 1)) * DAY;
};
/** Milliseconds its clock is ahead of UTC at a moment. */
function ahead(s: Station, ms: number): number {
	const standard = s.utc * HOUR;
	if (!s.daylight) return standard;
	const at = ms + standard;
	const year = new Date(at).getUTCFullYear();
	const on = at >= sunday(year, 3, 2) + 2 * HOUR && at < sunday(year, 11, 1) + HOUR;
	return standard + (on ? HOUR : 0);
}
/** The moment its clock shows a date and time. */
export function momentOf(s: Station, date: string, time = '00:00'): number {
	const wall = wallMs(date, time);
	const summer = wall - (s.utc + 1) * HOUR;
	return s.daylight && ahead(s, summer) !== s.utc * HOUR ? summer : wall - s.utc * HOUR;
}
/** What its clock shows, to the nearest minute. */
export function clockAt(s: Station, ms: number): { date: string; time: string } {
	const wall = Math.round((ms + ahead(s, ms)) / MINUTE) * MINUTE;
	return { date: dateOf(wall), time: timeOf(wall) };
}

// ---- where the sun and moon stand -------------------------------------------------------

const RAD = Math.PI / 180;
const sin = (deg: number) => Math.sin(deg * RAD);
const cos = (deg: number) => Math.cos(deg * RAD);
const turn = (deg: number) => ((deg % 360) + 360) % 360;

/** Julian centuries from 2000, in the even time of the formulas: the earth's turning lags it. */
function centuries(ms: number): number {
	const y = (ms - Date.UTC(2000, 0, 1)) / (365.25 * DAY);
	const lag = 62.92 + 0.32217 * y + 0.005589 * y * y;
	return (ms / DAY + 2440587.5 - 2451545 + lag / 86400) / 36525;
}
/** What the earth's nodding adds to longitudes. */
const nutation = (t: number) =>
	-0.00478 * sin(125.04 - 1934.136 * t) -
	0.00037 * sin(2 * (280.4665 + 36000.7698 * t)) -
	0.00006 * sin(2 * (218.3165 + 481267.8813 * t));
const tilt = (t: number) => 23.439291 - 0.0130042 * t + 0.00256 * cos(125.04 - 1934.136 * t);

/**
 * The earth's longitude round the sun: size, phase and speed of each term, by the power of time
 * it goes with (Meeus, appendix III).
 */
const EARTH: [number, number, number][][] = [
	[
		[175347046, 0, 0],
		[3341656, 4.6692568, 6283.07585],
		[34894, 4.6261, 12566.1517],
		[3497, 2.7441, 5753.3849],
		[3418, 2.8289, 3.5231],
		[3136, 3.6277, 77713.7715],
		[2676, 4.4181, 7860.4194],
		[2343, 6.1352, 3930.2097],
		[1324, 0.7425, 11506.7698],
		[1273, 2.0371, 529.691],
		[1199, 1.1096, 1577.3435],
		[990, 5.233, 5884.927],
		[902, 2.045, 26.298],
		[857, 3.508, 398.149],
		[780, 1.179, 5223.694],
		[753, 2.533, 5507.553],
		[505, 4.583, 18849.228],
		[492, 4.205, 775.523],
		[357, 2.92, 0.067],
		[317, 5.849, 11790.629],
		[284, 1.899, 796.298],
		[271, 0.315, 10977.079]
	],
	[
		[628331966747, 0, 0],
		[206059, 2.678235, 6283.07585],
		[4303, 2.6351, 12566.1517],
		[425, 1.59, 3.523],
		[119, 5.796, 26.298],
		[109, 2.966, 1577.344]
	],
	[
		[52919, 0, 0],
		[8720, 1.0721, 6283.0758]
	]
];
/** Apparent longitude along the ecliptic, in degrees. */
function sunLongitude(t: number): number {
	const tau = t / 10;
	let earth = 0;
	EARTH.forEach((terms, power) => {
		for (const [size, phase, speed] of terms)
			earth += size * Math.cos(phase + speed * tau) * tau ** power;
	});
	// Seen from here it stands opposite, and light takes its time.
	return turn(earth / 1e8 / RAD + 180 - 0.00569 + nutation(t));
}

/** Multiples of D, M, M' and F; then the sine term of longitude and the cosine term of distance. */
const LONGITUDE: [number, number, number, number, number, number][] = [
	[0, 0, 1, 0, 6288774, -20905355],
	[2, 0, -1, 0, 1274027, -3699111],
	[2, 0, 0, 0, 658314, -2955968],
	[0, 0, 2, 0, 213618, -569925],
	[0, 1, 0, 0, -185116, 48888],
	[0, 0, 0, 2, -114332, -3149],
	[2, 0, -2, 0, 58793, 246158],
	[2, -1, -1, 0, 57066, -152138],
	[2, 0, 1, 0, 53322, -170733],
	[2, -1, 0, 0, 45758, -204586],
	[0, 1, -1, 0, -40923, -129620],
	[1, 0, 0, 0, -34720, 108743],
	[0, 1, 1, 0, -30383, 104755],
	[2, 0, 0, -2, 15327, 10321],
	[0, 0, 1, 2, -12528, 0],
	[0, 0, 1, -2, 10980, 79661],
	[4, 0, -1, 0, 10675, -34782],
	[0, 0, 3, 0, 10034, -23210],
	[4, 0, -2, 0, 8548, -21636],
	[2, 1, -1, 0, -7888, 24208],
	[2, 1, 0, 0, -6766, 30824],
	[1, 0, -1, 0, -5163, -8379],
	[1, 1, 0, 0, 4987, -16675],
	[2, -1, 1, 0, 4036, -12831],
	[2, 0, 2, 0, 3994, -10445],
	[4, 0, 0, 0, 3861, -11650],
	[2, 0, -3, 0, 3665, 14403],
	[0, 1, -2, 0, -2689, -7003],
	[2, 0, -1, 2, -2602, 0],
	[2, -1, -2, 0, 2390, 10056],
	[1, 0, 1, 0, -2348, 6322],
	[2, -2, 0, 0, 2236, -9884]
];
/** The same multiples, and the sine term of latitude. */
const LATITUDE: [number, number, number, number, number][] = [
	[0, 0, 0, 1, 5128122],
	[0, 0, 1, 1, 280602],
	[0, 0, 1, -1, 277693],
	[2, 0, 0, -1, 173237],
	[2, 0, -1, 1, 55413],
	[2, 0, -1, -1, 46271],
	[2, 0, 0, 1, 32573],
	[0, 0, 2, 1, 17198],
	[2, 0, 1, -1, 9266],
	[0, 0, 2, -1, 8822],
	[2, -1, 0, -1, 8216],
	[2, 0, -2, -1, 4324],
	[2, 0, 1, 1, 4200],
	[2, 1, 0, -1, -3359],
	[2, -1, -1, 1, 2463],
	[2, -1, 0, 1, 2211],
	[2, -1, -1, -1, 2065],
	[0, 1, -1, -1, -1870],
	[4, 0, -1, -1, 1828],
	[0, 1, 0, 1, -1794],
	[0, 0, 0, 3, -1749]
];

interface Moon {
	lon: number;
	lat: number;
	/** Kilometers from the center of the earth. */
	far: number;
}
function moonAt(t: number): Moon {
	const l = 218.3164477 + 481267.88123421 * t - 0.0015786 * t * t;
	const d = 297.8501921 + 445267.1114034 * t - 0.0018819 * t * t;
	const m = 357.5291092 + 35999.0502909 * t - 0.0001536 * t * t;
	const mm = 134.9633964 + 477198.8675055 * t + 0.0087414 * t * t;
	const f = 93.272095 + 483202.0175233 * t - 0.0036539 * t * t;
	/** The earth's path grows rounder, which weakens every term with the sun's anomaly in it. */
	const e = 1 - 0.002516 * t - 0.0000074 * t * t;
	const weight = (n: number) => e ** Math.abs(n);
	const a1 = 119.75 + 131.849 * t;
	let lon = 3958 * sin(a1) + 1962 * sin(l - f) + 318 * sin(53.09 + 479264.29 * t);
	let far = 0;
	for (const [nd, nm, nmm, nf, s, c] of LONGITUDE) {
		const at = nd * d + nm * m + nmm * mm + nf * f;
		lon += s * weight(nm) * sin(at);
		far += c * weight(nm) * cos(at);
	}
	let lat =
		-2235 * sin(l) +
		382 * sin(313.45 + 481266.484 * t) +
		175 * (sin(a1 - f) + sin(a1 + f)) +
		127 * sin(l - mm) -
		115 * sin(l + mm);
	for (const [nd, nm, nmm, nf, s] of LATITUDE)
		lat += s * weight(nm) * sin(nd * d + nm * m + nmm * mm + nf * f);
	return {
		lon: turn(l + lon / 1e6 + nutation(t)),
		lat: lat / 1e6,
		far: 385000.56 + far / 1000
	};
}

/** Degrees above the horizon, as seen from the center of the earth. */
function altitude(s: Station, ms: number, lon: number, lat: number, t: number): number {
	const e = tilt(t);
	const ra = Math.atan2(sin(lon) * cos(e) - Math.tan(lat * RAD) * sin(e), cos(lon)) / RAD;
	const dec = Math.asin(sin(lat) * cos(e) + cos(lat) * sin(e) * sin(lon));
	const days = ms / DAY + 2440587.5 - 2451545;
	const sidereal = 280.46061837 + 360.98564736629 * days + nutation(t) * cos(e);
	const hour = sidereal + s.lon - ra;
	return Math.asin(sin(s.lat) * Math.sin(dec) + cos(s.lat) * Math.cos(dec) * cos(hour)) / RAD;
}
function sunAltitude(s: Station, ms: number): number {
	const t = centuries(ms);
	return altitude(s, ms, sunLongitude(t), 0, t);
}
/** Above the height at which its upper edge shows: the air lifts it, and nearness lowers it. */
function moonClear(s: Station, ms: number): number {
	const t = centuries(ms);
	const moon = moonAt(t);
	const parallax = Math.asin(6378.14 / moon.far) / RAD;
	return altitude(s, ms, moon.lon, moon.lat, t) - (0.7275 * parallax - 34 / 60);
}
/** How far the moon is ahead of the sun: 0 when new, 180 when full. */
function elongation(ms: number): number {
	const t = centuries(ms);
	return turn(moonAt(t).lon - sunLongitude(t));
}
/** How much of its face is lit, 0 to 1. */
function litAt(ms: number): number {
	const t = centuries(ms);
	const moon = moonAt(t);
	return (1 - cos(moon.lat) * cos(moon.lon - sunLongitude(t))) / 2;
}

// ---- when things happen --------------------------------------------------------------------

/** Every moment in a span at which something passes zero, and whether it was rising. */
function crossings(
	f: (ms: number) => number,
	from: number,
	to: number,
	step: number
): { at: number; up: boolean }[] {
	const out: { at: number; up: boolean }[] = [];
	let was = f(from);
	for (let a = from; a < to; a += step) {
		const b = Math.min(a + step, to);
		const is = f(b);
		if (was < 0 !== is < 0) {
			let [lo, hi] = [a, b];
			while (hi - lo > 1000) {
				const mid = (lo + hi) / 2;
				if (f(mid) < 0 === was < 0) lo = mid;
				else hi = mid;
			}
			out.push({ at: hi, up: is >= 0 });
		}
		was = is;
	}
	return out;
}
/** Past a mark on the circle, as a number that passes zero there and nowhere near it. */
const past = (deg: number, mark: number) => turn(deg - mark + 180) - 180;
/** When something that goes steadily round the circle passes each of its four quarters. */
function quarters(
	f: (ms: number) => number,
	from: number,
	to: number
): { at: number; quarter: 0 | 1 | 2 | 3 }[] {
	return ([0, 1, 2, 3] as const)
		.flatMap((quarter) =>
			// The jump from 180 to -180, half way round, goes the other way.
			crossings((ms) => past(f(ms), quarter * 90), from, to, DAY)
				.filter((c) => c.up)
				.map((c) => ({ at: c.at, quarter }))
		)
		.sort((a, b) => a.at - b.at);
}

export type Phase = 'new' | 'first' | 'full' | 'last';
const PHASES: Phase[] = ['new', 'first', 'full', 'last'];
export const PHASE_NAMES: Record<Phase, string> = {
	new: 'New moon',
	first: 'First quarter',
	full: 'Full moon',
	last: 'Last quarter'
};
/** What the moon is on a day that none of the four falls on, by the quarter it has passed. */
const BETWEEN = ['Waxing crescent', 'Waxing gibbous', 'Waning gibbous', 'Waning crescent'];
export const SEASON_NAMES = [
	'March equinox',
	'June solstice',
	'September equinox',
	'December solstice'
] as const;

export interface Dated<T> {
	date: string;
	time: string;
	what: T;
}
/** A day takes in all that its clock, which shows whole minutes, gives a time in that day. */
const startOf = (s: Station, date: string) => momentOf(s, date) - MINUTE / 2;
/** The moon's four phases that fall on any of these days, the last day included. */
export function phasesIn(s: Station, first: string, last: string): Dated<Phase>[] {
	return quarters(elongation, startOf(s, first), startOf(s, addDays(last, 1))).map((q) => ({
		...dayClock(s, q.at, first, last),
		what: PHASES[q.quarter]!
	}));
}
export function seasonsIn(
	s: Station,
	first: string,
	last: string
): Dated<(typeof SEASON_NAMES)[number]>[] {
	return quarters(
		(ms) => sunLongitude(centuries(ms)),
		startOf(s, first),
		startOf(s, addDays(last, 1))
	).map((q) => ({ ...dayClock(s, q.at, first, last), what: SEASON_NAMES[q.quarter] }));
}
/** Rounding to the minute never carries a thing out of the days it was looked for in. */
function dayClock(s: Station, ms: number, first: string, last: string) {
	const at = clockAt(s, ms);
	if (at.date > last) return { date: last, time: '23:59' };
	return at.date < first ? { date: first, time: '00:00' } : at;
}

/** The new moon a day falls under, that day's own included, and the one after it. */
export function newMoons(s: Station, date: string): { last: Dated<Phase>; next: Dated<Phase> } {
	const near = phasesIn(s, addDays(date, -31), addDays(date, 31)).filter((p) => p.what === 'new');
	return {
		last: near.findLast((p) => p.date <= date)!,
		next: near.find((p) => p.date > date)!
	};
}

/** What the sun does on a day at a height: when it passes it, or that it stays to one side. */
export interface Span {
	from?: string;
	to?: string;
	/** All day above it, or never. */
	all?: 'up' | 'down';
}
export interface AstronomicalDay {
	date: string;
	/** The sun's upper edge above the horizon. */
	sun: Span;
	/** Less than 6 degrees under it: dim at either end, and dark outside it. */
	civil: Span;
	/** Less than 12 degrees under it: still some light on the horizon. */
	nautical: Span;
	/** Minutes from sunrise to sunset. */
	dayLength: number;
	moonrise?: string;
	moonset?: string;
	/** Where the moon is as the day begins. */
	moonUp: boolean;
	phase: string;
	/** Given when one of the four phases falls on the day itself. */
	exact?: { phase: Phase; time: string };
	/** Percent of its face lit at noon. */
	lit: number;
	season?: { name: string; time: string };
}

const SUN_EDGE = -50 / 60;
const CIVIL = -6;
const NAUTICAL = -12;

export function astronomicalDay(s: Station, date: string): AstronomicalDay {
	const from = startOf(s, date);
	const to = startOf(s, addDays(date, 1));
	const time = (ms: number) => dayClock(s, ms, date, date).time;
	let light = 0;
	const span = (height: number): Span => {
		const f = (ms: number) => sunAltitude(s, ms) - height;
		const at = crossings(f, from, to, 10 * MINUTE);
		if (height === SUN_EDGE) {
			const marks = [from, ...at.map((c) => c.at), to];
			let up = f(from) >= 0;
			for (let i = 1; i < marks.length; i++, up = !up) if (up) light += marks[i]! - marks[i - 1]!;
		}
		if (!at.length) return { all: f(from) >= 0 ? 'up' : 'down' };
		const rise = at.find((c) => c.up);
		const set = at.findLast((c) => !c.up);
		return {
			...(rise ? { from: time(rise.at) } : {}),
			...(set ? { to: time(set.at) } : {})
		};
	};
	const moon = crossings((ms) => moonClear(s, ms), from, to, 10 * MINUTE);
	const rise = moon.find((c) => c.up);
	const set = moon.find((c) => !c.up);
	const exact = phasesIn(s, date, date)[0];
	const season = seasonsIn(s, date, date)[0];
	const noon = momentOf(s, date, '12:00');
	const sun = span(SUN_EDGE);
	return {
		date,
		sun,
		civil: span(CIVIL),
		nautical: span(NAUTICAL),
		dayLength: Math.round(light / MINUTE),
		...(rise ? { moonrise: time(rise.at) } : {}),
		...(set ? { moonset: time(set.at) } : {}),
		moonUp: moonClear(s, from) >= 0,
		phase: exact ? PHASE_NAMES[exact.what] : BETWEEN[Math.floor(elongation(noon) / 90)]!,
		...(exact ? { exact: { phase: exact.what, time: exact.time } } : {}),
		lit: Math.round(100 * litAt(noon)),
		...(season ? { season: { name: season.what, time: season.time } } : {})
	};
}

export type Daylight = 'day' | 'civil' | 'nautical' | 'night';
/** How things stand at one moment. */
export function lightAt(
	s: Station,
	date: string,
	time: string
): { sun: Daylight; moonUp: boolean; lit: number } {
	const ms = momentOf(s, date, time);
	const height = sunAltitude(s, ms);
	return {
		sun:
			height >= SUN_EDGE
				? 'day'
				: height >= CIVIL
					? 'civil'
					: height >= NAUTICAL
						? 'nautical'
						: 'night',
		moonUp: moonClear(s, ms) >= 0,
		lit: Math.round(100 * litAt(ms))
	};
}
