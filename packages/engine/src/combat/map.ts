/**
 * A map: squares of one SWADE inch, and what the GM has painted on each. Every kind of ground on it
 * is listed once, and each row says which kind its squares are, run by run, so that the largest map
 * is small to save and to send while little is painted on it.
 */
import { z } from 'zod';
import { LIGHTS, lightName } from './light.ts';
import { FightError } from './table.ts';

export const MAX_SIDE = 200;
/** A square is 2 yards across. It is kept with each map, so that one of another scale may come. */
export const YARDS = 2;
/** Different kinds of ground on one map: far more than anybody needs, yet a bound. */
const MAX_KINDS = 400;

export const COVERS = [
	{ value: -2, name: 'Light cover' },
	{ value: -4, name: 'Medium cover' },
	{ value: -6, name: 'Heavy cover' },
	{ value: -8, name: 'Near Total cover' }
] as const;

const oneOf = (values: readonly { value: number }[]) =>
	z.number().refine((n) => values.some((v) => v.value === n));
const fields = {
	/** The penalty to hit whoever is behind it, and what it takes to shoot through. */
	cover: oneOf(COVERS),
	hardness: z.number().int().min(1).max(60),
	difficult: z.literal(true),
	impassable: z.literal(true),
	/** Nobody sees through it. */
	opaque: z.literal(true),
	/** What it does to whoever is in it, in the GM's words. */
	hazard: z.string().trim().min(1).max(120),
	/** Its own light, in place of the fight's. */
	light: oneOf(LIGHTS),
	/** How far above the rest, or below it, in inches. */
	height: z
		.number()
		.int()
		.min(-60)
		.max(60)
		.refine((n) => n !== 0),
	note: z.string().trim().min(1).max(300),
	/** Painted, but players are not told: to them it is bare ground. */
	secret: z.literal(true),
	/** Players see that there is a square, and nothing of what is on it. */
	hidden: z.literal(true)
};
export const Ground = z.strictObject(fields).partial();
export type Ground = z.infer<typeof Ground>;
type Field = keyof Ground;
const FIELDS = Object.keys(fields) as Field[];

/** What a stroke changes: what is not named stays, and `null` takes it off. */
export const Paint = z.strictObject({
	/** Bare ground first, and then the rest. */
	clear: z.literal(true).optional(),
	...(Object.fromEntries(FIELDS.map((k) => [k, fields[k].nullable().optional()])) as {
		[K in Field]: z.ZodOptional<z.ZodNullable<(typeof fields)[K]>>;
	})
});
export type Paint = z.infer<typeof Paint>;

const Side = z.number().int().min(1).max(MAX_SIDE);
const Place = z
	.number()
	.int()
	.min(0)
	.max(MAX_SIDE - 1);
/** So many squares in a row, from this one to the right: x, y, how many. */
export const Run = z.tuple([Place, Place, Side]);
export type Run = z.infer<typeof Run>;
export const Runs = z
	.array(Run)
	.min(1)
	.max((MAX_SIDE * MAX_SIDE) / 2);

/**
 * A picture under the squares, from their top left corner. It is kept in tiles of two sizes: `fine`
 * ones, and `coarse` ones that show more squares at a quarter of the detail, to look at it whole.
 */
export const Picture = z.strictObject({
	id: z.uuid(),
	/** How many squares it covers. */
	w: Side,
	h: Side,
	/** Pixels across a square in the fine tiles. */
	px: z.number().int().min(8).max(64).multipleOf(4)
});
export type Picture = z.infer<typeof Picture>;
/** Squares across a tile of each size. */
export const TILE = { fine: 10, coarse: 40 } as const;
export type TileSize = keyof typeof TILE;
/** The most pixels a picture has in its fine tiles. */
export const MAX_PIXELS = 64_000_000;
export const pixelsPer = (p: Pick<Picture, 'px'>, size: TileSize) =>
	size === 'fine' ? p.px : p.px / 4;
/** Whether there is such a tile, and the squares it shows. */
export function tileOf(p: Picture, size: TileSize, x: number, y: number) {
	const n = TILE[size];
	if (![x, y].every((i) => Number.isInteger(i) && i >= 0)) return undefined;
	const [w, h] = [Math.min(n, p.w - x * n), Math.min(n, p.h - y * n)];
	return w > 0 && h > 0 ? { x: x * n, y: y * n, w, h } : undefined;
}
/** Every tile of a picture. */
export function tilesOf(p: Picture): { size: TileSize; x: number; y: number }[] {
	return (['coarse', 'fine'] as const).flatMap((size) => {
		const [across, down] = [Math.ceil(p.w / TILE[size]), Math.ceil(p.h / TILE[size])];
		return Array.from({ length: across * down }, (_, i) => ({
			size,
			x: i % across,
			y: Math.floor(i / across)
		}));
	});
}

export const FightMap = z
	.strictObject({
		/** The GM's name for it, which players are not sent. */
		name: z.string().trim().max(120),
		w: Side,
		h: Side,
		yards: z.number().min(0.5).max(1000),
		/** The first is always bare. */
		ground: z.array(Ground).min(1).max(MAX_KINDS),
		/** For each row, the kinds of its squares: "0*12,3,0*7". */
		rows: z.array(z.string().max(1000)).max(MAX_SIDE),
		picture: Picture.optional()
	})
	.superRefine((m, ctx) => {
		const wrong = (message: string) => ctx.addIssue({ code: 'custom', message });
		if (Object.keys(m.ground[0]!).length) wrong('The first kind of ground is not bare.');
		if (m.rows.length !== m.h) wrong('A row is missing.');
		for (const row of m.rows) {
			if (!/^\d{1,3}(\*\d{1,3})?(,\d{1,3}(\*\d{1,3})?)*$/.test(row)) return wrong('A bad row.');
			const runs = readRow(row);
			if (runs.some(([k, n]) => k >= m.ground.length || n < 1)) return wrong('A bad row.');
			if (runs.reduce((n, r) => n + r[1], 0) !== m.w) return wrong('A row of another length.');
		}
	});
export type FightMap = z.infer<typeof FightMap>;

// ---- rows -------------------------------------------------------------------------

const readRow = (row: string): [kind: number, n: number][] =>
	row.split(',').map((r) => {
		const [k, n] = r.split('*');
		return [Number(k), n === undefined ? 1 : Number(n)];
	});
/** Neighbors of a kind become one run, or where they met would tell that something was there. */
function writeRow(runs: readonly (readonly [number, number])[]): string {
	const out: [number, number][] = [];
	for (const [k, n] of runs) {
		const last = out.at(-1);
		if (last?.[0] === k) last[1] += n;
		else out.push([k, n]);
	}
	return out.map(([k, n]) => (n === 1 ? `${k}` : `${k}*${n}`)).join(',');
}

type Grid = Pick<FightMap, 'w' | 'h' | 'ground' | 'rows'>;
/** The kind of every square, row after row, for drawing. */
export function squaresOf(m: Grid): Uint16Array {
	const out = new Uint16Array(m.w * m.h);
	m.rows.forEach((row, y) => {
		let at = y * m.w;
		for (const [k, n] of readRow(row)) out.fill(k, at, (at += n));
	});
	return out;
}
const isOn = (m: { w: number; h: number }, x: number, y: number) =>
	x >= 0 && y >= 0 && x < m.w && y < m.h;
export function groundAt(m: Grid, x: number, y: number): Ground {
	if (!isOn(m, x, y)) return {};
	let left = x;
	for (const [k, n] of readRow(m.rows[y]!)) if ((left -= n) < 0) return m.ground[k]!;
	return {};
}

const keyOf = (g: Ground) => JSON.stringify(FIELDS.map((k) => g[k] ?? null));
/** The same squares with each kind made into another: alike ones become one, unused ones go. */
function remade(rows: [number, number][][], kinds: readonly Ground[]) {
	const ground: Ground[] = [{}];
	const index = new Map([[keyOf({}), 0]]);
	const to = new Map<number, number>();
	const place = (k: number) => {
		const known = to.get(k);
		if (known !== undefined) return known;
		const key = keyOf(kinds[k]!);
		let at = index.get(key);
		if (at === undefined) {
			at = ground.length;
			index.set(key, at);
			ground.push(kinds[k]!);
		}
		to.set(k, at);
		return at;
	};
	const out = rows.map((r) => writeRow(r.map(([k, n]) => [place(k), n] as const)));
	return { ground, rows: out };
}

// ---- making and painting --------------------------------------------------------------

export function blankMap(w: number, h: number, name = ''): FightMap {
	if (![w, h].every((n) => Number.isInteger(n) && n >= 1 && n <= MAX_SIDE))
		throw new FightError(`A map is from 1 to ${MAX_SIDE} squares each way.`);
	return {
		name: name.trim().slice(0, 120),
		w,
		h,
		yards: YARDS,
		ground: [{}],
		rows: Array.from({ length: h }, () => writeRow([[0, w]]))
	};
}

function painted(g: Ground, { clear, ...set }: Paint): Ground {
	const out: Record<string, unknown> = clear ? {} : { ...g };
	for (const [k, v] of Object.entries(set))
		if (v === null) delete out[k];
		else if (v !== undefined) out[k] = v;
	// Hardness is that of the cover.
	if (out.cover === undefined) delete out.hardness;
	return out as Ground;
}

/** The map after a stroke. What of it is off the map is left out. */
export function paintMap(m: FightMap, runs: readonly Run[], paint: Paint): FightMap {
	const kinds = [...m.ground];
	const to = new Map<number, number>();
	const over = (k: number) => {
		let at = to.get(k);
		if (at === undefined) {
			at = kinds.length;
			kinds.push(painted(kinds[k]!, paint));
			to.set(k, at);
		}
		return at;
	};
	const strokes = new Map<number, Run[]>();
	for (const r of runs) strokes.set(r[1], [...(strokes.get(r[1]) ?? []), r]);
	const rows = m.rows.map((row, y) => {
		const mine = strokes.get(y);
		if (!mine) return readRow(row);
		const cells = readRow(row).flatMap(([k, n]) => Array.from({ length: n }, () => k));
		const hit = new Set<number>();
		for (const [x, , n] of mine) for (let i = x; i < Math.min(m.w, x + n); i++) hit.add(i);
		return cells.map((k, x): [number, number] => [hit.has(x) ? over(k) : k, 1]);
	});
	const next = remade(rows, kinds);
	if (next.ground.length > MAX_KINDS)
		throw new FightError('There are too many different kinds of ground on this map.');
	return { ...m, ...next };
}

/** Squares taken off or added at the right and the bottom. */
export function resizeMap(m: FightMap, w: number, h: number): FightMap {
	const blank = blankMap(w, h);
	const rows = blank.rows.map((_, y): [number, number][] => {
		if (y >= m.h) return [[0, w]];
		let left = w;
		const kept = readRow(m.rows[y]!).flatMap(([k, n]): [number, number][] => {
			const take = Math.min(left, n);
			left -= take;
			return take ? [[k, take]] : [];
		});
		return left ? [...kept, [0, left]] : kept;
	});
	return { ...m, w, h, ...remade(rows, m.ground) };
}

// ---- reading ----------------------------------------------------------------------------

/** What is there, in words. */
export function groundText(g: Ground): string[] {
	return [
		...(g.hidden ? ['Hidden from players'] : []),
		...(g.cover === undefined
			? []
			: [
					`${COVERS.find((c) => c.value === g.cover)!.name}, −${-g.cover}${g.hardness ? `, Hardness ${g.hardness}` : ''}`
				]),
		...(g.impassable ? ['Impassable'] : []),
		...(g.opaque ? ['Blocks sight'] : []),
		...(g.difficult ? ['Difficult Ground'] : []),
		...(g.hazard ? [`Hazard: ${g.hazard}`] : []),
		...(g.light === undefined ? [] : [`${lightName(g.light)}${g.light ? `, −${-g.light}` : ''}`]),
		...(g.height ? [`${Math.abs(g.height)}″ ${g.height > 0 ? 'up' : 'down'}`] : []),
		...(g.secret ? ['Players are not told'] : []),
		...(g.note ? [`Note: ${g.note}`] : [])
	];
}

/** Where somebody is: the top left square of those it takes up, and how many each way if not one. */
export const Spot = z.strictObject({
	x: Place,
	y: Place,
	size: z.number().int().min(1).max(20).optional()
});
export type Spot = z.infer<typeof Spot>;
export const sizeOf = (s: Spot) => s.size ?? 1;

/**
 * How far apart, in squares, with every second diagonal counted as two (Matt's ruling). It goes by
 * the nearest squares of each, and those side by side are 1 apart.
 */
export function distance(a: Spot, b: Spot): number {
	const gap = (p: number, ps: number, q: number, qs: number) =>
		Math.max(0, q - (p + ps - 1), p - (q + qs - 1));
	const dx = gap(a.x, sizeOf(a), b.x, sizeOf(b));
	const dy = gap(a.y, sizeOf(a), b.y, sizeOf(b));
	const slant = Math.min(dx, dy);
	return Math.max(dx, dy) + Math.floor(slant / 2);
}

export const fits = (m: { w: number; h: number }, s: Spot) =>
	isOn(m, s.x, s.y) && isOn(m, s.x + sizeOf(s) - 1, s.y + sizeOf(s) - 1);

/** So many free squares, the nearest first, for a group put down together. */
export function roomFor(m: Grid, taken: readonly Spot[], from: Spot, count: number): Spot[] {
	const free: { s: Spot; far: number }[] = [];
	const full = new Set(
		taken.flatMap((t) =>
			Array.from(
				{ length: sizeOf(t) ** 2 },
				(_, i) => `${t.x + (i % sizeOf(t))},${t.y + Math.floor(i / sizeOf(t))}`
			)
		)
	);
	const kinds = squaresOf(m);
	for (let y = 0; y < m.h; y++)
		for (let x = 0; x < m.w; x++)
			if (!full.has(`${x},${y}`) && !m.ground[kinds[y * m.w + x]!]!.impassable)
				free.push({ s: { x, y }, far: distance(from, { x, y }) });
	return free
		.sort((a, b) => a.far - b.far)
		.slice(0, count)
		.map((f) => f.s);
}

// ---- for players --------------------------------------------------------------------------

/** A map without what is the GM's: its name, the notes, and all that is secret or hidden. */
export type SeenMap = Omit<FightMap, 'name'>;
export function seenMap(m: FightMap): SeenMap {
	const kinds = m.ground.map((g): Ground => {
		if (g.hidden) return { hidden: true };
		if (g.secret) return {};
		const { note: _, ...rest } = g;
		return rest;
	});
	return {
		w: m.w,
		h: m.h,
		yards: m.yards,
		...remade(m.rows.map(readRow), kinds),
		...(m.picture ? { picture: m.picture } : {})
	};
}
/**
 * Which squares of a tile players may not see, row after row: 1 for one that is hidden, or cut off
 * the map. The same for the GM's map and for the one players are sent. `squares` is `squaresOf(m)`.
 */
export function tileMask(
	m: Grid,
	squares: Uint16Array,
	at: { x: number; y: number; w: number; h: number }
): string {
	let out = '';
	for (let y = at.y; y < at.y + at.h; y++)
		for (let x = at.x; x < at.x + at.w; x++)
			out += !isOn(m, x, y) || m.ground[squares[y * m.w + x]!]!.hidden ? '1' : '0';
	return out;
}
/** A short name for a mask, so that a tile is asked for again when what is hidden on it changes. */
export function maskKey(mask: string): string {
	if (!mask.includes('1')) return '0';
	let [a, b] = [0x811c9dc5, 0x9e3779b9];
	for (let i = 0; i < mask.length; i++) {
		const c = mask.charCodeAt(i);
		a = Math.imul(a ^ c, 0x01000193) >>> 0;
		b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
		b = (b ^ (b >>> 13)) >>> 0;
	}
	return a.toString(36) + b.toString(36);
}
/** Whether players are kept from being told of ground that the picture may show them. */
export const picturesSecret = (m: Pick<FightMap, 'ground' | 'picture'>): boolean =>
	Boolean(m.picture) && m.ground.some((g) => g.secret && !g.hidden);
/** Whether players see any of the ground it stands on. */
export function inView(m: Grid, s: Spot): boolean {
	for (let y = s.y; y < s.y + sizeOf(s); y++)
		for (let x = s.x; x < s.x + sizeOf(s); x++) if (!groundAt(m, x, y).hidden) return true;
	return false;
}
