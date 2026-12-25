<script lang="ts">
	import {
		distance,
		groundAt,
		groundText,
		maskKey,
		pixelsPer,
		squaresOf,
		tileMask,
		tileOf,
		type TileSize,
		type Run,
		type SeenMap,
		type Spot
	} from '@sw-char/engine';
	import type { Snippet } from 'svelte';
	import { drawGround, initials, KEY, type Token, type Tool } from './draw.ts';
	import { tilesIn } from './picture.ts';
	import { boxed, brushed, filled, runsOf, type At } from './strokes.ts';

	/**
	 * A map with its grid, what is painted on it, and whoever is there. Only the part in view is drawn,
	 * so the largest map is no slower than a small one.
	 */
	let {
		map,
		tiles,
		tokens = [],
		gm = false,
		tool,
		selected = $bindable(),
		onpaint,
		ontap,
		onmove,
		busy = false,
		about
	}: {
		map: SeenMap;
		/** The address of a tile of its picture. For players `key` says what is hidden on it. */
		tiles: (size: TileSize, x: number, y: number, key: string) => string;
		tokens?: Token[];
		gm?: boolean;
		/** Painting; without it the pointer looks, and moves tokens if they can be moved. */
		tool?: Tool;
		/** The token that distances are measured from. */
		selected?: string;
		onpaint?: (runs: Run[]) => void;
		/** A square was pressed; `true` if that was all it was for. */
		ontap?: (at: Spot) => boolean;
		onmove?: (id: string, at: Spot) => void;
		busy?: boolean;
		/** More to do about the square being looked at. */
		about?: Snippet<[at: { x: number; y: number }, from: Token | undefined]>;
	} = $props();

	const LEAST = 1.5;
	const MOST = 72;

	let view = $state<HTMLElement>();
	let all = $state<HTMLElement>();
	let canvas = $state<HTMLCanvasElement>();
	let wide = $state(0);
	let tall = $state(0);
	let left = $state(0);
	let top = $state(0);
	/** Pixels across a square, once chosen; until then the whole width of the map is shown. */
	let chosen = $state<number>();
	const fitted = $derived(wide ? Math.max(LEAST, Math.min(36, wide / map.w)) : 24);
	const cell = $derived(chosen ?? fitted);
	const squares = $derived(squaresOf(map));

	/** The room there is, which scroll bars come and go in as the map grows and shrinks. */
	$effect(() => {
		if (!view || !all) return;
		const el = view;
		const measure = () => {
			wide = el.clientWidth;
			tall = el.clientHeight;
		};
		measure();
		const seen = new ResizeObserver(measure);
		seen.observe(el);
		seen.observe(all);
		return () => seen.disconnect();
	});

	function zoom(by: number) {
		if (!view) return;
		const to = Math.max(LEAST, Math.min(MOST, cell * by));
		// What is in the middle stays there.
		const mid = { x: (left + wide / 2) / cell, y: (top + tall / 2) / cell };
		chosen = to;
		requestAnimationFrame(() => view?.scrollTo(mid.x * to - wide / 2, mid.y * to - tall / 2));
	}

	// ---- the pointer --------------------------------------------------------------

	/** The square being looked at, and the ones about to be painted. */
	let look = $state<{ x: number; y: number }>();
	let stroke = $state.raw<number[]>();
	let from: At | undefined;
	let last: At | undefined;

	const clamp = (n: number, most: number) => Math.max(0, Math.min(most - 1, n));
	function squareAt(e: PointerEvent | MouseEvent) {
		const box = all!.getBoundingClientRect();
		return {
			x: clamp(Math.floor((e.clientX - box.left) / cell), map.w),
			y: clamp(Math.floor((e.clientY - box.top) / cell), map.h)
		};
	}

	let pan: { x: number; y: number; left: number; top: number } | undefined;
	let dragged = false;
	function down(e: PointerEvent) {
		if (e.button !== 0) return;
		dragged = false;
		if (tool) {
			e.preventDefault();
			all!.setPointerCapture(e.pointerId);
			from = last = squareAt(e);
			stroke =
				tool.shape === 'brush'
					? brushed(map, from, from, tool.size)
					: tool.shape === 'box'
						? boxed(map, from, from)
						: filled(map, squares, from);
		} else if (e.pointerType === 'mouse') {
			pan = { x: e.clientX, y: e.clientY, left, top };
		}
	}
	function move(e: PointerEvent) {
		if (stroke && from && last && tool) {
			const at = squareAt(e);
			look = at;
			if (at.x === last.x && at.y === last.y) return;
			if (tool.shape === 'brush') stroke = stroke.concat(brushed(map, last, at, tool.size));
			else if (tool.shape === 'box') stroke = boxed(map, from, at);
			last = at;
		} else if (pan && e.buttons & 1) {
			const [dx, dy] = [e.clientX - pan.x, e.clientY - pan.y];
			if (Math.abs(dx) + Math.abs(dy) > 5) dragged = true;
			if (dragged) view!.scrollTo(pan.left - dx, pan.top - dy);
		} else if (e.pointerType === 'mouse' && !carried) look = squareAt(e);
	}
	function up() {
		pan = undefined;
		const done = stroke;
		stroke = undefined;
		from = last = undefined;
		if (done && !busy) onpaint?.(runsOf(map, done));
	}
	function cancel() {
		pan = undefined;
		stroke = undefined;
		from = last = undefined;
		carried = undefined;
	}
	function tap(e: MouseEvent) {
		if (tool || dragged) return;
		const at = squareAt(e);
		look = at;
		ontap?.(at);
	}

	// ---- tokens --------------------------------------------------------------------------

	/** A token being dragged: where it was taken hold of, and the square it is over. */
	let carried = $state<{ id: string; dx: number; dy: number; x: number; y: number }>();
	const movable = $derived(Boolean(onmove) && !tool);
	const chosenToken = $derived(tokens.find((t) => t.id === selected));

	function grab(e: PointerEvent, t: Token) {
		if (tool) return;
		e.stopPropagation();
		if (e.button !== 0 || !movable || busy) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		const at = squareAt(e);
		carried = { id: t.id, dx: at.x - t.x, dy: at.y - t.y, x: t.x, y: t.y };
	}
	function carry(e: PointerEvent, t: Token) {
		if (carried?.id !== t.id) return;
		const at = squareAt(e);
		const most = (n: number) => n - (t.size ?? 1) + 1;
		carried = {
			...carried,
			x: clamp(at.x - carried.dx, most(map.w)),
			y: clamp(at.y - carried.dy, most(map.h))
		};
		look = { x: carried.x, y: carried.y };
	}
	function drop(t: Token) {
		const at = carried;
		carried = undefined;
		if (at?.id !== t.id || (at.x === t.x && at.y === t.y)) return;
		send(t.id, at);
	}
	/**
	 * Where a token was just moved to. It is drawn there until the answer comes, and several presses
	 * of the arrow keys are sent as one move.
	 */
	let held = $state<{ id: string; x: number; y: number; sent: boolean }>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	function send(id: string, to: At) {
		clearTimeout(timer);
		held = { id, x: to.x, y: to.y, sent: true };
		onmove?.(id, { x: to.x, y: to.y });
	}
	$effect(() => {
		if (held?.sent && !busy) held = undefined;
	});
	$effect(() => () => clearTimeout(timer));
	const ARROWS: Record<string, [number, number]> = {
		ArrowLeft: [-1, 0],
		ArrowRight: [1, 0],
		ArrowUp: [0, -1],
		ArrowDown: [0, 1]
	};
	function keyed(e: KeyboardEvent, t: Token) {
		const by = ARROWS[e.key];
		if (!by || !movable) return;
		e.preventDefault();
		if (held && (held.sent || held.id !== t.id)) return;
		const at = held ?? t;
		const to = { x: at.x + by[0], y: at.y + by[1] };
		const size = t.size ?? 1;
		if (busy || to.x < 0 || to.y < 0 || to.x + size > map.w || to.y + size > map.h) return;
		held = { id: t.id, ...to, sent: false };
		look = to;
		clearTimeout(timer);
		timer = setTimeout(() => {
			if (to.x !== t.x || to.y !== t.y) send(t.id, to);
			else held = undefined;
		}, 500);
	}
	/** Where each is drawn: those that share a square are set apart a little. */
	const drawn = $derived(
		tokens.map((t, i) => {
			const before = tokens.slice(0, i).filter((o) => o.x === t.x && o.y === t.y).length;
			const at = carried?.id === t.id ? carried : held?.id === t.id ? held : t;
			return {
				t,
				x: at.x,
				y: at.y,
				size: (t.size ?? 1) * cell,
				shift: carried?.id === t.id ? 0 : before * 0.2
			};
		})
	);

	// ---- what is looked at --------------------------------------------------------------------

	const here = $derived(look && look.x < map.w && look.y < map.h ? look : undefined);
	const on = $derived(
		here
			? tokens.filter(
					(t) =>
						here.x >= t.x &&
						here.y >= t.y &&
						here.x < t.x + (t.size ?? 1) &&
						here.y < t.y + (t.size ?? 1)
				)
			: []
	);
	const words = $derived.by(() => {
		if (!here) return '';
		const ground = groundAt(map, here.x, here.y);
		const text = ground.hidden && !gm ? ['Not seen'] : groundText(ground);
		return [...on.map((t) => t.name), ...text].join('; ');
	});
	const far = $derived.by(() => {
		if (!here || !chosenToken) return undefined;
		const start = carried ? tokens.find((t) => t.id === carried!.id)! : chosenToken;
		const n = distance(start, on.find((t) => t.id !== start.id) ?? here);
		return n ? `${n}″ (${n * map.yards} yards) from ${carried ? 'where it was' : start.name}` : '';
	});
	const key = $derived(KEY.filter((k) => (gm || !k.gm) && map.ground.some(k.has)));
	const shownAs = (k: (typeof KEY)[number]) => (canvas: HTMLCanvasElement) => {
		const ctx = canvas.getContext('2d')!;
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, 24, 24);
		drawGround(ctx, k.ground, 0, 0, 24, gm);
	};

	// ---- its picture --------------------------------------------------------------------------

	/** Tiles by their address, and the last one there was for each place, until a newer has come. */
	const images: Record<string, { img: HTMLImageElement; ready: boolean; at: string }> = {};
	const latest: Record<string, string> = {};
	/** Goes up when a tile has come, to draw again. */
	let come = $state(0);
	let gone = false;
	$effect(() => () => {
		gone = true;
	});
	function fetchTile(url: string, at: string, tries = 0) {
		const img = new Image();
		const entry = { img, ready: false, at };
		images[url] = entry;
		img.onload = () => {
			if (gone || images[url] !== entry) return;
			entry.ready = true;
			latest[at] = url;
			come++;
		};
		img.onerror = () => {
			if (gone || tries >= 4) return;
			setTimeout(
				() => images[url] === entry && !gone && fetchTile(url, at, tries + 1),
				2000 << tries
			);
		};
		img.src = url;
	}
	/** Forget those out of view once there are many: each takes a megabyte or more. */
	function forget(needed: Set<string>) {
		const all = Object.keys(images);
		if (all.length <= needed.size + 60) return;
		for (const url of all) {
			const { at } = images[url]!;
			if (needed.has(at)) continue;
			if (latest[at] === url) delete latest[at];
			delete images[url];
		}
	}
	function drawPicture(
		ctx: CanvasRenderingContext2D,
		c: number,
		box: [number, number, number, number]
	) {
		const p = map.picture;
		if (!p) return;
		const fine = c * (window.devicePixelRatio || 1) > pixelsPer(p, 'coarse') * 1.25;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- used up within this call
		const needed = new Set<string>();
		// The coarse ones first, to be there while the fine ones come.
		for (const size of fine ? (['coarse', 'fine'] as const) : (['coarse'] as const))
			for (const { x, y } of tilesIn(p, size, ...box)) {
				const shows = tileOf(p, size, x, y)!;
				const at = `${p.id} ${size} ${x} ${y}`;
				needed.add(at);
				const key = gm ? '' : `${p.id}.${maskKey(tileMask(map, squares, shows))}`;
				const url = tiles(size, x, y, key);
				if (!images[url]) fetchTile(url, at);
				const had = images[url]?.ready ? images[url] : images[latest[at] ?? ''];
				if (!had?.ready) continue;
				// To whole pixels, or seams show between them.
				const [l, t] = [Math.round(shows.x * c - left), Math.round(shows.y * c - top)];
				const r = Math.round((shows.x + shows.w) * c - left);
				const b = Math.round((shows.y + shows.h) * c - top);
				ctx.drawImage(had.img, l, t, r - l, b - t);
			}
		forget(needed);
	}

	// ---- drawing ------------------------------------------------------------------------------

	const across = $derived(Math.min(wide, Math.ceil(map.w * cell)));
	const high = $derived(Math.min(tall, Math.ceil(map.h * cell)));
	$effect(() => {
		const ctx = canvas?.getContext('2d');
		if (!ctx || !canvas || !across || !high) return;
		const sharp = window.devicePixelRatio || 1;
		canvas.width = Math.round(across * sharp);
		canvas.height = Math.round(high * sharp);
		ctx.scale(sharp, sharp);
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, across, high);
		void come;
		const c = cell;
		const x0 = Math.max(0, Math.floor(left / c));
		const y0 = Math.max(0, Math.floor(top / c));
		const x1 = Math.min(map.w, Math.ceil((left + across) / c));
		const y1 = Math.min(map.h, Math.ceil((top + high) / c));
		ctx.imageSmoothingQuality = 'high';
		drawPicture(ctx, c, [x0, y0, x1, y1]);
		const over = Boolean(map.picture);
		for (let y = y0; y < y1; y++)
			for (let x = x0; x < x1; x++) {
				const k = squares[y * map.w + x]!;
				if (k) drawGround(ctx, map.ground[k]!, x * c - left, y * c - top, c, gm, over);
			}
		// Every fifth line is heavier, to count by; zoomed far out there are only those.
		for (const step of c >= 7 ? [1, 5] : [5]) {
			ctx.strokeStyle = step === 5 ? 'rgba(35, 33, 29, .38)' : 'rgba(35, 33, 29, .16)';
			ctx.lineWidth = 1;
			ctx.beginPath();
			for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
				const at = Math.round(x * c - left) + 0.5;
				ctx.moveTo(at, 0);
				ctx.lineTo(at, high);
			}
			for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
				const at = Math.round(y * c - top) + 0.5;
				ctx.moveTo(0, at);
				ctx.lineTo(across, at);
			}
			if (over && (step === 5 || c >= 16)) {
				// On a dark picture dark lines are lost, so they have a light edge.
				ctx.save();
				ctx.strokeStyle = step === 5 ? 'rgba(255, 255, 255, .45)' : 'rgba(255, 255, 255, .2)';
				ctx.lineWidth = 3;
				ctx.stroke();
				ctx.restore();
			}
			ctx.stroke();
		}
		if (stroke) {
			ctx.fillStyle = 'rgba(138, 47, 29, .4)';
			for (const i of new Set(stroke))
				ctx.fillRect((i % map.w) * c - left, Math.floor(i / map.w) * c - top, c, c);
		}
		if (here) {
			ctx.strokeStyle = '#8a2f1d';
			ctx.lineWidth = 2;
			ctx.strokeRect(here.x * c - left + 1, here.y * c - top + 1, c - 2, c - 2);
		}
	});
</script>

<div class="board">
	<div class="zoom">
		<button type="button" class="secondary" aria-label="Zoom out" onclick={() => zoom(1 / 1.4)}>
			−
		</button>
		<button type="button" class="secondary" aria-label="Zoom in" onclick={() => zoom(1.4)}>
			+
		</button>
		<button type="button" class="link" onclick={() => (chosen = undefined)}>Whole width</button>
		<span class="muted">
			{map.w} × {map.h} squares, {map.w * map.yards} × {map.h * map.yards} yards
		</span>
	</div>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		class="view"
		role="region"
		aria-label="Map"
		tabindex="0"
		bind:this={view}
		style:height="min(70vh, {Math.ceil(map.h * cell) + 2}px)"
		onscroll={() => {
			left = view!.scrollLeft;
			top = view!.scrollTop;
		}}
	>
		<!-- What can be done with the pointer is told in words below, and tokens take the arrow keys. -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div
			class={{ all: true, painting: tool }}
			style:width="{map.w * cell}px"
			style:height="{map.h * cell}px"
			bind:this={all}
			onpointerdown={down}
			onpointermove={move}
			onpointerup={up}
			onpointercancel={cancel}
			onclick={tap}
		>
			<canvas bind:this={canvas} style:width="{across}px" style:height="{high}px"></canvas>
			{#each drawn as { t, x, y, size, shift } (t.id)}
				<button
					type="button"
					class={[
						'token',
						t.side,
						{ down: t.down, now: t.now, unseen: t.unseen, picked: t.id === selected, movable }
					]}
					style:left="{(x + shift) * cell}px"
					style:top="{(y + shift) * cell}px"
					style:width="{size}px"
					style:height="{size}px"
					style:font-size="{Math.max(7, size * 0.36)}px"
					title={t.name}
					aria-label="{t.name}, column {t.x + 1}, row {t.y + 1}{t.down ? ', down' : ''}{t.unseen
						? ', hidden from players'
						: ''}"
					aria-pressed={t.id === selected}
					onpointerdown={(e) => grab(e, t)}
					onpointermove={(e) => carry(e, t)}
					onpointerup={() => drop(t)}
					onpointercancel={cancel}
					onkeydown={(e) => keyed(e, t)}
					onclick={(e) => {
						if (tool) return;
						e.stopPropagation();
						selected = t.id;
						look = { x: t.x, y: t.y };
					}}
				>
					{size >= 15 ? initials(t.name) : ''}
				</button>
			{/each}
		</div>
	</div>
	<p class="look">
		{#if here}
			<strong>Column {here.x + 1}, row {here.y + 1}.</strong>
			{words ? `${words}.` : map.picture ? 'Nothing painted.' : 'Bare ground.'}
			{#if far}<span class="muted">{far}.</span>{/if}
			{#if about}{@render about(here, chosenToken)}{/if}
		{:else}
			<span class="muted">
				Press a square to see what is there{tokens.length ? ', and how far it is' : ''}.
			</span>
		{/if}
	</p>
	{#if key.length}
		<ul class="key" aria-label="What is on the map">
			{#each key as k (k.text)}
				<li>
					<canvas width="24" height="24" {@attach shownAs(k)}></canvas>
					{(gm && k.forGm) || k.text}
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.zoom {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.6rem;
		align-items: center;
		margin-bottom: 0.4rem;
	}
	.zoom button {
		margin: 0;
	}
	.zoom .secondary {
		min-width: 2.5rem;
		min-height: 2.5rem;
		padding: 0;
	}
	.view {
		overflow: auto;
		border: 1px solid var(--rule);
		background: var(--rule);
		overscroll-behavior: contain;
	}
	.all {
		position: relative;
		user-select: none;
		-webkit-user-select: none;
	}
	.painting {
		cursor: crosshair;
		touch-action: none;
	}
	.all > canvas {
		position: sticky;
		top: 0;
		left: 0;
		display: block;
	}
	.token {
		position: absolute;
		margin: 0;
		padding: 0;
		display: grid;
		place-items: center;
		border: 2px solid #fff;
		border-radius: 50%;
		box-shadow: 0 0 0 1px var(--ink);
		color: #fff;
		line-height: 1;
		overflow: hidden;
		background: #51606e;
	}
	.token.heroes {
		background: var(--ok);
	}
	/* Sides differ in shape too, and not only in color. */
	.token.foes {
		background: var(--accent);
		border-radius: 18%;
	}
	.token.movable {
		cursor: grab;
		touch-action: none;
	}
	.token.unseen {
		border-style: dashed;
		opacity: 0.75;
	}
	.token.down {
		opacity: 0.5;
		text-decoration: line-through;
	}
	.token.now {
		box-shadow:
			0 0 0 1px var(--ink),
			0 0 0 4px #e0a82e;
	}
	.token.picked {
		outline: 3px solid var(--ink);
		outline-offset: 2px;
		z-index: 1;
	}
	.painting .token {
		pointer-events: none;
		opacity: 0.6;
	}
	.look {
		margin: 0.5rem 0 0;
		min-height: 3rem;
	}
	.key {
		list-style: none;
		margin: 0.25rem 0 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		font-size: 0.9rem;
	}
	.key li {
		display: flex;
		gap: 0.35rem;
		align-items: center;
	}
	.key canvas {
		width: 1.25rem;
		height: 1.25rem;
		border: 1px solid var(--rule);
	}
</style>
