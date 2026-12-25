import {
	MAX_PIXELS,
	MAX_SIDE,
	Picture,
	pixelsPer,
	TILE,
	tileOf,
	tilesOf,
	type TileSize
} from '@sw-char/engine';

/** How a picture lies on the squares: how many it spans, and where its corner is. */
export interface Lie {
	across: number;
	down: number;
	/** How far right of the map's corner, and how far below, in squares; less than 0 cuts some off. */
	x: number;
	y: number;
}

/** The map such a picture makes. A sliver of a square at its right or bottom edge is left out. */
export function mapFor(l: Lie): { w: number; h: number } | undefined {
	const side = (n: number) => Math.max(1, Math.ceil(n - 0.1));
	const [w, h] = [side(l.x + l.across), side(l.y + l.down)];
	const good = [l.across, l.down, l.x, l.y].every(Number.isFinite) && l.across > 0 && l.down > 0;
	return good && l.x + l.across > 0 && l.y + l.down > 0 && w <= MAX_SIDE && h <= MAX_SIDE
		? { w, h }
		: undefined;
}

/** Pixels to keep across a square: what the picture has, as far as that is of use and has room. */
export function detail(lie: Lie, wide: number, high: number, map: { w: number; h: number }) {
	const has = Math.max(wide / lie.across, high / lie.down);
	const most = Math.min(64, has, Math.sqrt(MAX_PIXELS / (map.w * map.h)));
	return Math.max(8, Math.floor(most / 4) * 4);
}

/** Under this a tile gets through; the server takes no more than 500,000. */
const MOST = 480_000;
async function encoded(canvas: HTMLCanvasElement): Promise<Blob> {
	const as = (type: string, quality: number) =>
		new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
	for (const quality of [0.9, 0.75, 0.55, 0.35]) {
		let blob = await as('image/webp', quality);
		// Safari does not write webp, and gives a png.
		if (blob?.type !== 'image/webp') blob = await as('image/jpeg', quality);
		if (blob && blob.size <= MOST) return blob;
	}
	throw new Error('The picture could not be cut up.');
}

/**
 * Cut the picture into tiles and send them, one at a time: the server never has to take in the
 * whole of it. `sent` is told how much of it is there, from 0 to 1.
 */
export async function sendPicture(
	source: ImageBitmap,
	lie: Lie,
	at: string,
	sent: (part: number) => void,
	stopped: () => boolean
): Promise<Picture> {
	const map = mapFor(lie);
	if (!map) throw new Error('That is not the size of a map.');
	const send = async (url: string, init: RequestInit) => {
		for (let again = 0; ; again++) {
			const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) }).catch(
				() => undefined
			);
			const body = (await res?.json().catch(() => null)) as { message?: string } | null | undefined;
			if (res?.ok && body) return body;
			// What the server refuses it would refuse again.
			if (res && res.status < 500) throw new Error(body?.message ?? 'The picture was not taken.');
			if (again === 2)
				throw new Error(body?.message ?? 'The server did not answer, so the picture is not there.');
			await new Promise((done) => setTimeout(done, 1000 * (again + 1)));
		}
	};
	const px = detail(lie, source.width, source.height, map);
	const picture = Picture.parse(
		await send(at, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ ...map, px })
		})
	);
	const tiles = tilesOf(picture);
	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d')!;
	for (const [i, { size, x, y }] of tiles.entries()) {
		if (stopped()) throw new Error('Stopped.');
		const shows = tileOf(picture, size, x, y)!;
		const each = pixelsPer(picture, size);
		canvas.width = shows.w * each;
		canvas.height = shows.h * each;
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.imageSmoothingQuality = 'high';
		// Only this tile's part of the picture, and what of it there is.
		const [sx, sy] = [source.width / lie.across, source.height / lie.down];
		const l = Math.max(0, (shows.x - lie.x) * sx);
		const t = Math.max(0, (shows.y - lie.y) * sy);
		const r = Math.min(source.width, (shows.x + shows.w - lie.x) * sx);
		const b = Math.min(source.height, (shows.y + shows.h - lie.y) * sy);
		if (r > l && b > t)
			ctx.drawImage(
				source,
				l,
				t,
				r - l,
				b - t,
				(l / sx + lie.x - shows.x) * each,
				(t / sy + lie.y - shows.y) * each,
				((r - l) / sx) * each,
				((b - t) / sy) * each
			);
		const body = await encoded(canvas);
		await send(`${at}/${picture.id}/${size}/${x}/${y}`, {
			method: 'PUT',
			headers: { 'Content-Type': body.type },
			body
		});
		sent((i + 1) / tiles.length);
	}
	return picture;
}

/** The tiles that show these squares, x1 and y1 not included. */
export function tilesIn(
	p: Picture,
	size: TileSize,
	x0: number,
	y0: number,
	x1: number,
	y1: number
): { x: number; y: number }[] {
	const n = TILE[size];
	const out: { x: number; y: number }[] = [];
	if (x0 >= p.w || y0 >= p.h) return out;
	for (let y = Math.floor(y0 / n); y * n < Math.min(y1, p.h); y++)
		for (let x = Math.floor(x0 / n); x * n < Math.min(x1, p.w); x++) out.push({ x, y });
	return out;
}
