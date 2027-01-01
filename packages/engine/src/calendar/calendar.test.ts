import { describe, expect, it } from 'vitest';
import {
	addDays,
	addMonths,
	astronomicalDay,
	clockAt,
	dateText,
	isDate,
	isMonth,
	isTime,
	lightAt,
	momentOf,
	newMoons,
	phasesIn,
	seasonsIn,
	timeText,
	weeksOf,
	type Station
} from './index.ts';

const salem: Station = { name: 'Salem', lat: 37.7, lon: -91.5, utc: -6, daylight: false };
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
/** Both give a time within a minute of each other, or neither does. */
function near(got: string | undefined, published: string | undefined, what: string): void {
	expect(got === undefined, `${what}: ${got} for ${published}`).toBe(published === undefined);
	if (got && published)
		expect(
			Math.abs(minutes(got) - minutes(published)),
			`${what}: ${got} for ${published}`
		).toBeLessThanOrEqual(1);
}

describe('dates', () => {
	it('are real ones, within the years the formulas are good for', () => {
		for (const d of ['2046-10-29', '2048-02-29', '1900-01-01', '2199-12-31'])
			expect(isDate(d), d).toBe(true);
		for (const d of ['2046-02-29', '2046-13-01', '2046-1-1', '1899-12-31', '2200-01-01', '', 'x'])
			expect(isDate(d), d).toBe(false);
		expect(isMonth('2046-11')).toBe(true);
		expect(isMonth('2046-13')).toBe(false);
		expect(isTime('23:59')).toBe(true);
		expect(isTime('24:00')).toBe(false);
	});
	it('go over the ends of months and years', () => {
		expect(addDays('2046-12-31', 1)).toBe('2047-01-01');
		expect(addDays('2048-03-01', -1)).toBe('2048-02-29');
		expect(addMonths('2046-12', 1)).toBe('2047-01');
		expect(addMonths('2047-01', -1)).toBe('2046-12');
	});
	it('are written out with their weekday', () => {
		expect(dateText('2046-11-05')).toBe('Monday, 5 November 2046');
		expect(timeText('17:03')).toBe('1703');
	});
	it('fill a month out to whole weeks', () => {
		const weeks = weeksOf('2046-11');
		expect(weeks[0]).toEqual([
			'2046-10-28',
			'2046-10-29',
			'2046-10-30',
			'2046-10-31',
			'2046-11-01',
			'2046-11-02',
			'2046-11-03'
		]);
		expect(weeks.at(-1)!.at(-1)).toBe('2046-12-01');
		// A month of four weeks exactly, and one that needs six.
		expect(weeksOf('2026-02')).toHaveLength(4);
		expect(weeksOf('2046-12')).toHaveLength(6);
	});
});

describe('the clock', () => {
	it('keeps one time all year unless told otherwise', () => {
		expect(momentOf(salem, '2047-07-04', '12:00')).toBe(Date.UTC(2047, 6, 4, 18));
	});
	it('goes forward and back with daylight saving time', () => {
		const s = { ...salem, daylight: true };
		const at = (date: string, time: string) => new Date(momentOf(s, date, time)).toISOString();
		// In 2046 from 11 March to 4 November.
		expect(at('2046-03-11', '01:59')).toBe('2046-03-11T07:59:00.000Z');
		expect(at('2046-03-11', '03:00')).toBe('2046-03-11T08:00:00.000Z');
		expect(at('2046-11-04', '00:59')).toBe('2046-11-04T05:59:00.000Z');
		expect(at('2046-11-04', '02:00')).toBe('2046-11-04T08:00:00.000Z');
		for (const [date, time] of [
			['2046-03-11', '03:30'],
			['2046-07-01', '23:10'],
			['2046-11-04', '01:30'],
			['2046-12-31', '23:59']
		] as const)
			expect(clockAt(s, momentOf(s, date, time))).toEqual({ date, time });
	});
});

/** The U.S. Naval Observatory, aa.usno.navy.mil, for 37.7 N, 91.5 W, in Central Standard Time. */
const PUBLISHED: [string, string, string, string, string, string?, string?][] = [
	// civil dawn, sunrise, sunset, civil dusk, moonrise, moonset
	['1950-11-12', '', '06:42', '16:57', '', '10:13', '19:16'],
	['2026-07-04', '04:19', '04:50', '19:31', '20:02', '22:24', '09:10'],
	['2027-02-14', '06:30', '06:57', '17:44', '18:11', '10:52', '01:15'],
	['2046-10-29', '06:01', '06:28', '17:10', '17:37', '06:48', '17:02'],
	['2046-11-05', '06:08', '06:36', '17:03', '17:30', '13:06', undefined],
	// The moon goes down on the stroke of midnight, which is this day's and not the last one's.
	['2046-11-06', '', '06:37', '17:02', '', '13:32', '00:00'],
	['2046-11-13', '06:16', '06:44', '16:56', '17:24', '16:39', '06:49'],
	['2046-12-21', '06:48', '07:18', '16:51', '17:20', '00:54', '12:17'],
	['2047-01-05', '06:52', '07:21', '17:01', '17:31', '12:02', '01:25'],
	['2047-03-20', '05:43', '06:09', '18:18', '18:44', '02:57', '12:55'],
	['2047-06-21', '04:13', '04:45', '19:31', '20:02', '03:02', '18:21'],
	['2047-09-22', '05:28', '05:54', '18:03', '18:29', '09:25', '19:38'],
	['2099-12-05', '', '07:06', '16:47', '', undefined, '12:45']
];
/** In universal time, from the same place. */
const PHASES =
	'first 2046-10-06 20:41, full 2046-10-14 23:41, last 2046-10-22 20:07, new 2046-10-29 11:17, first 2046-11-05 12:28, full 2046-11-13 17:04, last 2046-11-21 06:10, new 2046-11-27 21:50, first 2046-12-05 07:56, full 2046-12-13 09:55, last 2046-12-20 14:43, new 2046-12-27 10:39, first 2047-01-04 05:31, full 2047-01-12 01:21, last 2047-01-18 22:32, new 2047-01-26 01:43';

describe('astronomical data', () => {
	it.each(PUBLISHED)('match the published tables on %s', (date, dawn, up, down, dusk, mr, ms) => {
		const d = astronomicalDay(salem, date);
		if (dawn) near(d.civil.from, dawn, 'dawn');
		near(d.sun.from, up, 'sunrise');
		near(d.sun.to, down, 'sunset');
		if (dusk) near(d.civil.to, dusk, 'dusk');
		near(d.moonrise, mr, 'moonrise');
		near(d.moonset, ms, 'moonset');
		expect(Math.abs(d.dayLength - (minutes(down) - minutes(up)))).toBeLessThanOrEqual(1);
	});
	it('give the moon its phases, to the minute', () => {
		const got = phasesIn({ ...salem, utc: 0 }, '2046-10-01', '2047-01-31');
		const published = PHASES.split(', ').map((p) => p.split(' '));
		expect(got.map((p) => `${p.what} ${p.date}`)).toEqual(published.map((p) => `${p[0]} ${p[1]}`));
		got.forEach((p, i) => near(p.time, published[i]![2], `${p.what} ${p.date}`));
	});
	it('give the equinoxes and solstices', () => {
		const got = seasonsIn(salem, '2046-01-01', '2046-12-31');
		expect(got.map((s) => `${s.date} ${s.what}`)).toEqual([
			'2046-03-20 March equinox',
			'2046-06-20 June solstice',
			'2046-09-22 September equinox',
			'2046-12-21 December solstice'
		]);
		['04:58', '22:14', '14:21', '11:28'].forEach((t, i) => near(got[i]!.time, t, got[i]!.what));
	});
	it('name the moon by its phase on the day, and by where it stands between', () => {
		const phase = (date: string) => astronomicalDay(salem, date).phase;
		expect(phase('2046-10-28')).toBe('Waning crescent');
		expect(phase('2046-10-29')).toBe('New moon');
		expect(phase('2046-10-30')).toBe('Waxing crescent');
		expect(phase('2046-11-05')).toBe('First quarter');
		expect(phase('2046-11-10')).toBe('Waxing gibbous');
		expect(phase('2046-11-13')).toBe('Full moon');
		expect(phase('2046-11-17')).toBe('Waning gibbous');
		expect(astronomicalDay(salem, '2046-10-29').exact).toMatchObject({ phase: 'new' });
		expect(astronomicalDay(salem, '2046-11-13').lit).toBe(100);
		expect(astronomicalDay(salem, '2046-10-29').lit).toBe(0);
	});
	it('find the new moon a day falls under and the next, across a year', () => {
		const at = (date: string) => {
			const { last, next } = newMoons(salem, date);
			return [last.date, next.date];
		};
		expect(at('2046-10-28')[1]).toBe('2046-10-29');
		expect(at('2046-10-29')).toEqual(['2046-10-29', '2046-11-27']);
		expect(at('2046-11-26')).toEqual(['2046-10-29', '2046-11-27']);
		expect(at('2046-12-31')).toEqual(['2046-12-27', '2047-01-25']);
		// Every day has both, and never more than thirty days apart.
		for (let d = '2046-01-01'; d < '2048-01-01'; d = addDays(d, 5)) {
			const { last, next } = newMoons(salem, d);
			expect(last.date <= d && next.date > d && addDays(last.date, 30) >= next.date, d).toBe(true);
		}
	});
	it('leave out a moonrise or moonset on a day that has none', () => {
		const days = Array.from({ length: 30 }, (_, i) =>
			astronomicalDay(salem, addDays('2046-11-01', i))
		);
		expect(days.filter((d) => !d.moonrise)).toHaveLength(1);
		expect(days.filter((d) => !d.moonset)).toHaveLength(1);
	});
	it('say so where the sun does not set or does not rise', () => {
		const north = { ...salem, lat: 70, lon: 25, utc: 1 };
		const june = astronomicalDay(north, '2046-06-21');
		expect(june.sun).toEqual({ all: 'up' });
		expect(june.dayLength).toBe(1440);
		const december = astronomicalDay(north, '2046-12-21');
		expect(december.sun).toEqual({ all: 'down' });
		expect(december.dayLength).toBe(0);
	});
	it('tell how light it is at a moment', () => {
		const at = (time: string) => lightAt(salem, '2046-10-29', time);
		expect(at('12:00')).toMatchObject({ sun: 'day', moonUp: true });
		expect(at('17:25')).toMatchObject({ sun: 'civil', moonUp: false });
		expect(at('17:50')).toMatchObject({ sun: 'nautical', moonUp: false });
		expect(at('20:00')).toMatchObject({ sun: 'night', moonUp: false });
		expect(lightAt(salem, '2046-11-13', '23:00')).toMatchObject({ sun: 'night', moonUp: true });
	});
});
