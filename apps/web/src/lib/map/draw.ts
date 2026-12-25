import { type Ground } from '@sw-char/engine';

/** What to do where the pointer goes: paint that much, or only look. */
export interface Tool {
	shape: 'brush' | 'box' | 'fill';
	/** Squares across, for a brush. */
	size: number;
}
export interface Token {
	id: string;
	name: string;
	side: 'heroes' | 'foes' | 'others';
	x: number;
	y: number;
	size?: number;
	down: boolean;
	/** It is their turn. */
	now: boolean;
	/** Players do not see it: for the GM. */
	unseen?: boolean;
}

/** "Covenant Regular 3" is CR3, and "Don Wulf" is DW. */
export function initials(name: string): string {
	const words = name.split(/[\s-]+/).filter(Boolean);
	const number = /^\d+$/.test(words.at(-1) ?? '') ? words.pop()! : '';
	const letters = words.map((w) => /\p{L}/u.exec(w)?.[0]?.toUpperCase() ?? '').join('');
	return `${letters.slice(0, number ? 2 : 3)}${number}` || '?';
}

const COVER_LETTER: Record<number, string> = { [-2]: 'L', [-4]: 'M', [-6]: 'H', [-8]: 'N' };

/** The GM's ruling: what is secret still shows if the picture shows it, and the GM is told so. */
export const PICTURE_TELLS =
	'Players see the picture as it is, so what it shows here is no secret. Paint “Hidden from players” over anything it gives away.';

/** One square, `c` pixels across. Everything told by color is told by a letter or a sign too. */
export function drawGround(
	ctx: CanvasRenderingContext2D,
	g: Ground,
	x: number,
	y: number,
	c: number,
	gm: boolean,
	/** There is a picture under it, which is to show through. */
	over = false
): void {
	const fill = (style: string) => {
		ctx.fillStyle = style;
		ctx.fillRect(x, y, c, c);
	};
	/** What covers a bare square, and only tints one with a picture. */
	const cover = (style: string) => {
		ctx.globalAlpha = over ? 0.45 : 1;
		fill(style);
		ctx.globalAlpha = 1;
	};
	const slant = (style: string, step: number, wide: number) => {
		ctx.save();
		ctx.beginPath();
		ctx.rect(x, y, c, c);
		ctx.clip();
		ctx.strokeStyle = style;
		ctx.lineWidth = wide;
		ctx.beginPath();
		for (let d = step / 2; d < 2 * c; d += step) {
			ctx.moveTo(x + d, y);
			ctx.lineTo(x + d - c, y + c);
		}
		ctx.stroke();
		ctx.restore();
	};
	if (g.hidden && !gm) {
		fill('#a9a291');
		return slant('#8b8474', Math.max(4, c / 3), Math.max(1, c / 8));
	}

	const wall = g.impassable && g.opaque;
	if (g.difficult) cover('#ead9a8');
	if (g.cover !== undefined) fill(`rgba(47, 107, 58, ${0.08 - g.cover * 0.07})`);
	if (wall) cover('#4a453c');
	else if (g.impassable) cover('#a59d8c');
	else if (g.opaque) fill('rgba(74, 69, 60, 0.4)');
	if (g.hazard) fill('rgba(205, 90, 20, 0.4)');
	if (g.light !== undefined)
		fill(g.light ? `rgba(24, 28, 74, ${0.08 - g.light * 0.08})` : 'rgba(255, 214, 90, 0.4)');

	if (c >= 14) {
		const dark = wall || (g.light ?? 0) <= -4 || (g.cover ?? 0) <= -6;
		const ink = dark ? '#fff' : '#23211d';
		if (g.difficult) {
			ctx.strokeStyle = dark ? 'rgba(255,255,255,.6)' : 'rgba(110, 80, 20, .7)';
			ctx.lineWidth = 1;
			ctx.beginPath();
			for (const h of [0.72, 0.86]) {
				ctx.moveTo(x + c * 0.15, y + c * h);
				ctx.lineTo(x + c * 0.4, y + c * (h - 0.08));
				ctx.lineTo(x + c * 0.6, y + c * h);
				ctx.lineTo(x + c * 0.85, y + c * (h - 0.08));
			}
			ctx.stroke();
		}
		if (g.impassable && !wall) {
			ctx.strokeStyle = 'rgba(35, 33, 29, .55)';
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.moveTo(x + 2, y + 2);
			ctx.lineTo(x + c - 2, y + c - 2);
			ctx.moveTo(x + c - 2, y + 2);
			ctx.lineTo(x + 2, y + c - 2);
			ctx.stroke();
		}
		ctx.fillStyle = ink;
		ctx.font = `600 ${Math.round(c * 0.42)}px 'Segoe UI', system-ui, sans-serif`;
		ctx.textBaseline = 'top';
		ctx.textAlign = 'left';
		const sign = `${g.cover === undefined ? '' : COVER_LETTER[g.cover]}${g.hazard ? '!' : ''}`;
		/** With an edge, over a picture, to be read on any ground. */
		const write = (text: string, x: number, y: number) => {
			if (over) {
				ctx.strokeStyle = dark ? 'rgba(35, 33, 29, .8)' : 'rgba(255, 255, 255, .85)';
				ctx.lineWidth = Math.max(2, c * 0.09);
				ctx.lineJoin = 'round';
				ctx.strokeText(text, x, y);
			}
			ctx.fillText(text, x, y);
		};
		if (sign) write(sign, x + c * 0.1, y + c * 0.08);
		if (g.height) {
			ctx.textAlign = 'right';
			ctx.font = `600 ${Math.round(c * 0.34)}px 'Segoe UI', system-ui, sans-serif`;
			write(`${g.height > 0 ? '↑' : '↓'}${Math.abs(g.height)}`, x + c * 0.95, y + c * 0.1);
		}
	}
	if (!gm) return;
	if (g.note) {
		ctx.fillStyle = '#6a2a8a';
		ctx.beginPath();
		ctx.arc(x + c * 0.82, y + c * 0.82, Math.max(1.5, c * 0.1), 0, Math.PI * 2);
		ctx.fill();
	}
	if (g.secret && c >= 6) {
		ctx.save();
		ctx.strokeStyle = '#6a2a8a';
		ctx.lineWidth = Math.max(1, c * 0.07);
		ctx.setLineDash([c * 0.2, c * 0.14]);
		ctx.strokeRect(x + 2, y + 2, c - 4, c - 4);
		ctx.restore();
	}
	if (g.hidden) slant('rgba(35, 33, 29, .5)', Math.max(4, c / 3), Math.max(1, c / 14));
}

/** What a map may have on it, to explain what is drawn. */
export const KEY: {
	/** In words for the GM, where those for players do not do. */
	forGm?: string;
	text: string;
	ground: Ground;
	has: (g: Ground) => boolean;
	gm?: true;
}[] = [
	{ text: 'Light cover', ground: { cover: -2 }, has: (g) => g.cover === -2 },
	{ text: 'Medium cover', ground: { cover: -4 }, has: (g) => g.cover === -4 },
	{ text: 'Heavy cover', ground: { cover: -6 }, has: (g) => g.cover === -6 },
	{ text: 'Near Total cover', ground: { cover: -8 }, has: (g) => g.cover === -8 },
	{ text: 'Difficult Ground', ground: { difficult: true }, has: (g) => Boolean(g.difficult) },
	{
		text: 'Wall: impassable, and blocks sight',
		ground: { impassable: true, opaque: true },
		has: (g) => Boolean(g.impassable && g.opaque)
	},
	{
		text: 'Impassable',
		ground: { impassable: true },
		has: (g) => Boolean(g.impassable && !g.opaque)
	},
	{
		text: 'Blocks sight',
		ground: { opaque: true },
		has: (g) => Boolean(g.opaque && !g.impassable)
	},
	{ text: 'A hazard', ground: { hazard: 'x' }, has: (g) => Boolean(g.hazard) },
	{ text: 'Lit', ground: { light: 0 }, has: (g) => g.light === 0 },
	{ text: 'Dim', ground: { light: -2 }, has: (g) => g.light === -2 },
	{ text: 'Dark', ground: { light: -4 }, has: (g) => g.light === -4 },
	{ text: 'Pitch Darkness', ground: { light: -6 }, has: (g) => g.light === -6 },
	{ text: 'Higher or lower, in inches', ground: { height: 2 }, has: (g) => Boolean(g.height) },
	{
		text: 'Not seen',
		forGm: 'Hidden from players',
		ground: { hidden: true },
		has: (g) => Boolean(g.hidden)
	},
	{
		text: 'Players are not told',
		ground: { secret: true },
		has: (g) => Boolean(g.secret),
		gm: true
	},
	{ text: 'Has a note', ground: { note: 'x' }, has: (g) => Boolean(g.note), gm: true }
];
