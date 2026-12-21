/**
 * Repeatable chance. The same seed always gives the same draws, in the browser, on the server and
 * in a later version of Node, so a seed is enough to make a character again.
 */

/** cyrb53: a 53-bit hash of a string. */
function hash(text: string, salt = 0): number {
	let a = 0xdeadbeef ^ salt;
	let b = 0x41c6ce57 ^ salt;
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		a = Math.imul(a ^ c, 2654435761);
		b = Math.imul(b ^ c, 1597334677);
	}
	a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
	b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
	return 4294967296 * (2097151 & b) + (a >>> 0);
}

export class Chance {
	private s: number;

	constructor(seed: string) {
		this.s = hash(seed) >>> 0;
	}

	/** mulberry32: a number from 0 up to 1. */
	next(): number {
		this.s = (this.s + 0x6d2b79f5) | 0;
		let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	}

	/** A whole number from `min` to `max`, both included. */
	between(min: number, max: number): number {
		return min + Math.floor(this.next() * (max - min + 1));
	}

	pick<T>(list: readonly T[]): T {
		if (!list.length) throw new Error('Nothing to pick from.');
		return list[Math.floor(this.next() * list.length)]!;
	}

	/** One of the entries, by weight; undefined when none weighs anything. */
	weighted<T>(entries: readonly (readonly [T, number])[]): T | undefined {
		const total = entries.reduce((n, [, w]) => n + w, 0);
		if (total <= 0) return undefined;
		let at = this.next() * total;
		for (const [x, w] of entries) {
			at -= w;
			if (at < 0 && w > 0) return x;
		}
		return entries.findLast(([, w]) => w > 0)?.[0];
	}

	/** All the entries that weigh anything, the heavier ones likely first. */
	order<T>(entries: readonly (readonly [T, number])[]): T[] {
		return entries
			.filter(([, w]) => w > 0)
			.map(([x, w]) => ({ x, key: Math.log(1 - this.next()) / w }))
			.sort((a, b) => b.key - a.key)
			.map((e) => e.x);
	}
}

/**
 * A character's seed has a part for each thing that can be kept while the rest is rolled again:
 * who they are, their Hindrances, their attributes, and everything that follows from those.
 */
export const SEED_PARTS = ['person', 'hindrances', 'attributes', 'rest'] as const;
export type SeedPart = (typeof SEED_PARTS)[number];
export type Seed = Record<SeedPart, string>;

const PART = /^[a-z0-9]{1,8}$/;
const toPart = (n: number) => (n % 1679616).toString(36).padStart(4, '0');

/** Read a seed. Any words at all will do for one: they are turned into the four parts. */
export function parseSeed(text: string): Seed {
	const t = text.trim().toLowerCase();
	const parts = t.split('-');
	const own = parts.length === SEED_PARTS.length && parts.every((p) => PART.test(p));
	return Object.fromEntries(
		SEED_PARTS.map((k, i) => [k, own ? parts[i]! : toPart(hash(t, i + 1))])
	) as Seed;
}

export const formatSeed = (s: Seed): string => SEED_PARTS.map((k) => s[k]).join('-');

/** Roll the parts that are not kept. What follows from the rest can be kept only with it. */
export function reroll(seed: Seed, keep: Partial<Record<SeedPart, boolean>>, random: () => number) {
	const kept = keep.rest ? { ...keep, hindrances: true, attributes: true } : keep;
	return Object.fromEntries(
		SEED_PARTS.map((k) => [k, kept[k] ? seed[k] : toPart(Math.floor(random() * 1679616))])
	) as Seed;
}
