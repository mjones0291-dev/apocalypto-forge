import { TILE, type TileSize } from '@sw-char/engine';
import { CharacterError } from './characters.ts';

/** Which tile an address is of. */
export function tileAt(p: { size: string; x: string; y: string }): [TileSize, number, number] {
	if (!Object.hasOwn(TILE, p.size) || ![p.x, p.y].every((n) => /^\d{1,3}$/.test(n)))
		throw new CharacterError(404, 'No such part of the picture.');
	return [p.size as TileSize, Number(p.x), Number(p.y)];
}

/** `lasting` if this address will never stand for anything else. */
export const asTile = (data: Uint8Array, lasting: boolean): Response =>
	new Response(new Uint8Array(data), {
		headers: {
			'Content-Type': 'image/webp',
			'Cache-Control': lasting ? 'private, max-age=604800, immutable' : 'private, no-store'
		}
	});
