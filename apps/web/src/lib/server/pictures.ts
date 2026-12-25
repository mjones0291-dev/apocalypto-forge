import { randomUUID } from 'node:crypto';
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync
} from 'node:fs';
import path from 'node:path';
import {
	MAX_PIXELS,
	Picture,
	pixelsPer,
	squaresOf,
	tileMask,
	tileOf,
	tilesOf,
	type FightMap,
	type TileSize
} from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { CharacterError, gmOnly } from './characters.ts';
import { config } from './config.ts';
import type { Db } from './db.ts';

/**
 * The pictures under the GM's maps: one folder each on the data volume, with its tiles, and
 * `picture.json` to say how large it is. The GM's browser cuts the tiles. They are never changed
 * once they are there, so maps and fights that are copies of each other share them.
 */
const root = () => path.join(config.dataDir, 'pictures');
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function folder(id: string): string {
	if (!ID.test(id)) throw new CharacterError(404, 'No such picture.');
	return path.join(root(), id);
}
const fileOf = (p: Picture, size: TileSize, x: number, y: number) =>
	path.join(folder(p.id), `${size}-${x}-${y}.webp`);

/** What all pictures together may take of the volume, which the database is on as well. */
export const ROOM = 600_000_000;
/** The most that is taken for one tile; the server's own limit for a request is 512 KB. */
export const MAX_TILE = 500_000;
/** How long one that nothing uses is kept: it may be on its way here, or wanted back by Undo. */
const GRACE = 24 * 60 * 60 * 1000;

/** The image library is loaded when it is first needed: nothing else is to depend on it. */
async function sharp() {
	const lib = (await import('sharp')).default;
	// One small machine, and never the same tile twice in a row.
	lib.concurrency(1);
	lib.cache(false);
	return lib;
}

function about(id: string): Picture {
	const file = path.join(folder(id), 'picture.json');
	if (!existsSync(file)) throw new CharacterError(404, 'No such picture.');
	return JSON.parse(readFileSync(file, 'utf8')) as Picture;
}

const taken = () =>
	existsSync(root())
		? readdirSync(root(), { recursive: true, withFileTypes: true })
				.filter((f) => f.isFile())
				.reduce((n, f) => n + statSync(path.join(f.parentPath, f.name)).size, 0)
		: 0;

/** Make room for a picture of so many squares: its tiles come after. */
export function startPicture(db: Db, user: SessionUser, value: unknown): Picture {
	gmOnly(user);
	const read = Picture.omit({ id: true }).safeParse(value);
	if (!read.success || read.data.w * read.data.h * read.data.px ** 2 > MAX_PIXELS)
		throw new CharacterError(400, 'That is not the size of a map.');
	sweep(db);
	if (taken() > ROOM)
		throw new CharacterError(
			507,
			'There is no room for more pictures. Delete maps and finished fights that have one; the room is free a day later.'
		);
	const picture: Picture = { id: randomUUID(), ...read.data };
	mkdirSync(folder(picture.id), { recursive: true });
	writeFileSync(path.join(folder(picture.id), 'picture.json'), JSON.stringify(picture));
	return picture;
}

/** Keep one tile. It is made anew here, so that what is kept is a picture and nothing besides. */
export async function addTile(
	user: SessionUser,
	id: string,
	size: TileSize,
	x: number,
	y: number,
	data: Uint8Array
): Promise<void> {
	gmOnly(user);
	const picture = about(id);
	const at = tileOf(picture, size, x, y);
	if (!at) throw new CharacterError(404, 'No such part of the picture.');
	const file = fileOf(picture, size, x, y);
	// Sent again because the answer was lost.
	if (existsSync(file)) return;
	if (data.length > MAX_TILE) throw new CharacterError(413, 'That part of the picture is too big.');
	const px = pixelsPer(picture, size);
	const lib = await sharp();
	let made: Buffer;
	try {
		const image = lib(data, { limitInputPixels: 700 * 700, failOn: 'error' });
		const { width, height, format } = await image.metadata();
		if (width !== at.w * px || height !== at.h * px || !['webp', 'jpeg'].includes(format))
			throw new Error('not a tile');
		made = await image.flatten({ background: '#fff' }).webp({ quality: 85, effort: 3 }).toBuffer();
	} catch {
		throw new CharacterError(400, 'That is not a part of the picture.');
	}
	const part = `${file}.${randomUUID()}.part`;
	writeFileSync(part, made);
	renameSync(part, file);
}

/** Whether all of it is here, and it is the size it is said to be. */
export function isWhole(p: Picture): boolean {
	let known: Picture;
	try {
		known = about(p.id);
	} catch {
		return false;
	}
	if (known.w !== p.w || known.h !== p.h || known.px !== p.px) return false;
	const files = new Set(readdirSync(folder(p.id)));
	return tilesOf(p).every((t) => files.has(path.basename(fileOf(p, t.size, t.x, t.y))));
}

function tile(p: Picture, size: TileSize, x: number, y: number): Buffer {
	const file = tileOf(p, size, x, y) && fileOf(p, size, x, y);
	if (!file || !existsSync(file)) throw new CharacterError(404, 'No such part of the picture.');
	return readFileSync(file);
}

/** A tile as it is, for the GM. */
export function wholeTile(
	user: SessionUser,
	id: string,
	size: TileSize,
	x: number,
	y: number
): Buffer {
	gmOnly(user);
	return tile(about(id), size, x, y);
}

/** What players see in place of a square that is hidden from them. */
const COVER = [0xa9, 0xa2, 0x91] as const;
/** Tiles with something covered, the latest last: a table of players asks for the same ones. */
const covered = new Map<string, Promise<Buffer>>();
const MOST_COVERED = 150;

async function cover(raw: Buffer, mask: string, across: number, px: number): Promise<Buffer> {
	const lib = await sharp();
	const { data, info } = await lib(raw)
		.removeAlpha()
		.toColourspace('srgb')
		.raw()
		.toBuffer({ resolveWithObject: true });
	const { width, channels } = info;
	for (let i = 0; i < mask.length; i++) {
		if (mask[i] !== '1') continue;
		const [left, top] = [(i % across) * px, Math.floor(i / across) * px];
		for (let y = top; y < top + px; y++)
			for (let x = left; x < left + px; x++)
				for (let c = 0; c < channels; c++) data[(y * width + x) * channels + c] = COVER[c % 3]!;
	}
	return lib(data, { raw: { width, height: info.height, channels } })
		.webp({ quality: 85, effort: 2 })
		.toBuffer();
}

/**
 * A tile as players may see it on this map: hidden squares are covered before it leaves here. Also
 * the mask it was covered by.
 */
export async function seenTile(
	map: FightMap,
	size: TileSize,
	x: number,
	y: number
): Promise<{ data: Buffer; mask: string }> {
	const p = map.picture;
	const at = p && tileOf(p, size, x, y);
	if (!at) throw new CharacterError(404, 'No such part of the picture.');
	const mask = tileMask(map, squaresOf(map), at);
	if (!mask.includes('1')) return { data: tile(p, size, x, y), mask };
	const key = `${p.id} ${size} ${x} ${y} ${mask}`;
	const made = covered.get(key) ?? cover(tile(p, size, x, y), mask, at.w, pixelsPer(p, size));
	covered.delete(key);
	covered.set(key, made);
	if (covered.size > MOST_COVERED) covered.delete(covered.keys().next().value!);
	try {
		return { data: await made, mask };
	} catch (err) {
		covered.delete(key);
		throw err;
	}
}

// ---- those nothing uses any more -------------------------------------------------------

/** A map has let go of it. It is kept a day from now, for Undo. */
export function letGo(id: string): void {
	const dir = folder(id);
	if (existsSync(dir)) utimesSync(dir, new Date(), new Date());
}

/** Delete the pictures that no map and no fight uses, a day after they were last needed. */
export function sweep(db: Db, now = Date.now()): void {
	if (!existsSync(root())) return;
	const old = readdirSync(root()).filter(
		(id) => ID.test(id) && now - statSync(folder(id)).mtimeMs > GRACE
	);
	if (!old.length) return;
	const used = new Set(
		(
			db
				.prepare(
					`SELECT json_extract(map, '$.picture.id') AS id FROM maps
					 UNION SELECT json_extract(step, '$.map.picture.id') FROM fight_steps
						WHERE json_extract(step, '$.type') = 'map'`
				)
				.all() as unknown as { id: string | null }[]
		).map((r) => r.id)
	);
	for (const id of old) if (!used.has(id)) rmSync(folder(id), { recursive: true, force: true });
}
