import type { Run } from '@sw-char/engine';

/** Which squares a stroke covers, each as its place counted row after row. */
export interface At {
	x: number;
	y: number;
}
interface Size {
	w: number;
	h: number;
}

/** All that a brush so many squares across goes over from one square to another. */
export function brushed(m: Size, a: At, b: At, size: number): number[] {
	const steps = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), 1);
	const off = Math.floor((size - 1) / 2);
	const out = new Set<number>();
	for (let i = 0; i <= steps; i++) {
		const cx = Math.round(a.x + ((b.x - a.x) * i) / steps) - off;
		const cy = Math.round(a.y + ((b.y - a.y) * i) / steps) - off;
		for (let y = Math.max(0, cy); y < Math.min(m.h, cy + size); y++)
			for (let x = Math.max(0, cx); x < Math.min(m.w, cx + size); x++) out.add(y * m.w + x);
	}
	return [...out];
}

export function boxed(m: Size, a: At, b: At): number[] {
	const out: number[] = [];
	for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++)
		for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) out.push(y * m.w + x);
	return out;
}

/** Everything of a kind that hangs together with this square, side by side. */
export function filled(m: Size, squares: ArrayLike<number>, at: At): number[] {
	const start = at.y * m.w + at.x;
	const kind = squares[start];
	const out = new Set([start]);
	const todo = [start];
	while (todo.length) {
		const i = todo.pop()!;
		const x = i % m.w;
		for (const [ok, n] of [
			[x > 0, i - 1],
			[x < m.w - 1, i + 1],
			[i >= m.w, i - m.w],
			[i < m.w * (m.h - 1), i + m.w]
		] as const)
			if (ok && squares[n] === kind && !out.has(n)) {
				out.add(n);
				todo.push(n);
			}
	}
	return [...out];
}

export function runsOf(m: Size, some: Iterable<number>): Run[] {
	const out: Run[] = [];
	for (const i of [...new Set(some)].sort((a, b) => a - b)) {
		const [x, y] = [i % m.w, Math.floor(i / m.w)];
		const run = out.at(-1);
		if (run && run[1] === y && run[0] + run[2] === x) run[2]++;
		else out.push([x, y, 1]);
	}
	return out;
}
