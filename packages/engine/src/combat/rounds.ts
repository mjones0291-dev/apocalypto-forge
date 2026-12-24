/**
 * Rounds as a gear list writes them: "M4 (40 rounds)", "M4, 40 rounds", "20 silver rounds of 9mm".
 * Section 8 counts them by caliber, one number for each, whichever guns they are in or for.
 */
import type { Rules } from '../rules.ts';
import { weaponsIn, type Profile } from '../weapons.ts';

/** "5.56mm belt" and "5.56mm" are the same rounds; "12-gauge pump" takes 12-gauge. */
const roundName = (caliber: string) =>
	caliber
		.replace(/\s*\(.*\)$/, '')
		.replace(/ (?:belt|drum|pump)$/, '')
		.trim();

/** The kind of round a weapon takes: its caliber, or its own where it is listed with none. */
export const ammoOf = (w: Profile): string =>
	w.caliber ? roundName(w.caliber) : `${w.gun ?? w.name} rounds`;

const UNIT = '(?:round|shell|slug|arrow|bolt)s?';
const COUNT = new RegExp(
	`(?<![\\d.,/×-])(\\d+)( silver)? ${UNIT}(?![\\w-])|(?<=\\bfor )(\\d+) shots?\\b`,
	'gi'
);
/** A profile written out gives a magazine, not a supply: "(50/100/200, 2d12, RoF 4, 60 rounds)". */
const PROFILE = /\([^)]*(?:\dd\d|Str)[^)]*\)/g;
const plainText = (entry: string) => entry.replace(PROFILE, (p) => ' '.repeat(p.length));

/** The rounds an entry counts out, whatever they are for, and what it calls them. */
export const roundsIn = (entry: string): { n: number; unit: string }[] =>
	[...plainText(entry).matchAll(COUNT)].map((m) => ({
		n: Number(m[1] ?? m[3]),
		unit: m[3] ? 'shot' : (/(\w+)$/.exec(m[0])?.[1] ?? 'round')
	}));

interface Count {
	/** Where the number stands in the entry. */
	at: number;
	length: number;
	n: number;
	kind: string;
}

const squeeze = (s: string) => s.toLowerCase().replace(/[\s-]/g, '');
/** Whether an entry names a caliber, however it spaces it: "12 gauge", "5.56 mm". */
function names(entry: string, caliber: string): boolean {
	const [text, name] = [squeeze(entry), squeeze(caliber).replace(/mm$/, '')];
	for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1))
		if (!/[\d.]/.test(text[at - 1] ?? '') && !/\d/.test(text[at + name.length] ?? '')) return true;
	return false;
}

/** The rounds one entry of the gear list counts out. `kinds` are those the character's guns take. */
export function countsIn(entry: string, kinds: readonly string[], rules: Rules): Count[] {
	const found = [...plainText(entry).matchAll(COUNT)];
	if (!found.length) return [];
	// Rounds on their own say which they are; beside a gun they are the gun's.
	const gun = weaponsIn(entry, rules).find((w) => /^\d/.test(w.profile.shots ?? ''));
	const kind = gun ? ammoOf(gun.profile) : kinds.find((k) => names(entry, k));
	if (!kind) return [];
	return found.map((m) => {
		const number = m[1] ?? m[3]!;
		const silver = m[2] || (!gun && /\bsilver(?:ed)?\b/i.test(entry));
		return {
			at: m.index,
			length: number.length,
			n: Number(number),
			kind: silver ? `silver ${kind}` : kind
		};
	});
}

/**
 * The gear list with the rounds there are now in place of those it was written with. `now` gives the
 * count of a kind, or nothing where it is not counted. Entries that share a caliber share its count.
 */
export function gearNow(
	gear: readonly string[],
	kinds: readonly string[],
	now: (kind: string) => number | undefined,
	rules: Rules
): string[] {
	const counts = gear.map((g) => countsIn(g, kinds, rules));
	const mentions = (kind: string) => counts.flat().filter((c) => c.kind === kind).length;
	return gear.map((entry, i) =>
		counts[i]!.reduceRight((text, c) => {
			const n = now(c.kind);
			if (n === undefined) return text;
			const rest = text
				.slice(c.at + c.length)
				.replace(/^((?: silver)? (?:round|shell|slug|arrow|bolt|shot))s?/i, n === 1 ? '$1' : '$1s')
				.replace(/^(?: silver)? \w+/, (unit) => (mentions(c.kind) > 1 ? `${unit}, shared` : unit));
			return `${text.slice(0, c.at)}${n}${rest}`;
		}, entry)
	);
}

/** A weapon's entry as a name: the rounds beside it are counted elsewhere, and this would go stale. */
export function withoutRounds(entry: string): string {
	const plain = plainText(entry);
	let out = entry;
	const beside = new RegExp(
		`\\s*\\(\\d+(?: silver)? ${UNIT}\\)|(?:,| with| and) \\d+(?: silver)? ${UNIT}(?![\\w-])(?! of)`,
		'gi'
	);
	for (const m of [...plain.matchAll(beside)].reverse())
		out = out.slice(0, m.index) + out.slice(m.index + m[0].length);
	return out.trim() || entry;
}
