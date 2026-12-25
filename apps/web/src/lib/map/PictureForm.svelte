<script lang="ts">
	import { MAX_SIDE, YARDS, type Picture } from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import { mapFor, sendPicture, type Lie } from './picture.ts';

	/** Choose a picture, say how large it is, and shift it until its own grid meets the map's. */
	let {
		w,
		h,
		onpicture,
		busy = $bindable(false)
	}: {
		/** The map as it is now. */
		w: number;
		h: number;
		onpicture: (picture: Picture) => void;
		/** It is being sent. */
		busy?: boolean;
	} = $props();

	/** The largest that a browser can be counted on to open. */
	const MOST = 100_000_000;

	let source = $state.raw<ImageBitmap>();
	let problem = $state('');
	let opening = $state(false);
	let unit = $state<'squares' | 'yards'>('squares');
	let across = $state<number | null>(null);
	let down = $state<number | null>(null);
	let keep = $state(true);
	let x = $state<number | null>(0);
	let y = $state<number | null>(0);

	const each = $derived(unit === 'yards' ? YARDS : 1);
	const lie = $derived<Lie>({
		across: (across ?? NaN) / each,
		down: (down ?? NaN) / each,
		x: x ?? NaN,
		y: y ?? NaN
	});
	const size = $derived(source && mapFor(lie));
	const round = (n: number) => Math.round(n * 100) / 100;

	$effect(() => () => source?.close());

	async function open(file: File | undefined) {
		if (!file) return;
		problem = '';
		opening = true;
		try {
			const made = await createImageBitmap(file);
			if (made.width * made.height > MOST) {
				made.close();
				problem = 'That picture is too large. Make it smaller, to 10,000 pixels each way at most.';
				return;
			}
			source?.close();
			source = made;
			// As wide as the map is now, or as high if it would not fit.
			const span = Math.min(w, (h * made.width) / made.height);
			across = round((Math.abs(span - w) < 0.5 ? w : span) * each);
			down = round((across * made.height) / made.width);
			x = y = 0;
		} catch {
			problem = 'That is not a picture this browser can open.';
		} finally {
			opening = false;
		}
	}
	const ratio = $derived(source ? source.width / source.height : 1);
	const wider = () => keep && across && (down = round(across / ratio));
	const higher = () => keep && down && (across = round(down * ratio));
	function inUnit(to: 'squares' | 'yards') {
		const by = to === unit ? 1 : to === 'yards' ? YARDS : 1 / YARDS;
		if (across) across = round(across * by);
		if (down) down = round(down * by);
		unit = to;
	}
	const nudge = (dx: number, dy: number) => {
		x = round((x ?? 0) + dx);
		y = round((y ?? 0) + dy);
	};

	// ---- how it will look ----------------------------------------------------------------

	let zoom = $state(1);
	let wide = $state(0);
	let canvas = $state<HTMLCanvasElement>();
	let left = $state(0);
	let top = $state(0);
	let view = $state<HTMLElement>();
	const cell = $derived(size && wide ? Math.min(48, (wide - 2) / size.w, 480 / size.h) * zoom : 0);
	const tall = $derived(size ? Math.min(480, size.h * cell) : 0);
	const shown = $derived(size ? Math.min(wide, size.w * cell) : 0);
	$effect(() => {
		const ctx = canvas?.getContext('2d');
		if (!ctx || !canvas || !source || !size || !cell) return;
		const sharp = window.devicePixelRatio || 1;
		canvas.width = Math.round(shown * sharp);
		canvas.height = Math.round(tall * sharp);
		ctx.scale(sharp, sharp);
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, shown, tall);
		ctx.imageSmoothingQuality = 'medium';
		ctx.drawImage(
			source,
			lie.x * cell - left,
			lie.y * cell - top,
			lie.across * cell,
			lie.down * cell
		);
		// Light beside dark, to be seen on any picture.
		for (const [style, off] of [
			['rgba(255, 255, 255, .7)', 1],
			['rgba(170, 20, 20, .85)', 0]
		] as const) {
			ctx.strokeStyle = style;
			ctx.lineWidth = 1;
			ctx.beginPath();
			for (let i = Math.floor(left / cell); i * cell - left <= shown; i++) {
				const at = Math.round(i * cell - left) + 0.5 + off;
				ctx.moveTo(at, 0);
				ctx.lineTo(at, tall);
			}
			for (let i = Math.floor(top / cell); i * cell - top <= tall; i++) {
				const at = Math.round(i * cell - top) + 0.5 + off;
				ctx.moveTo(0, at);
				ctx.lineTo(shown, at);
			}
			ctx.stroke();
		}
	});

	let held: { px: number; py: number; x: number; y: number } | undefined;
	function drag(e: PointerEvent) {
		if (!held || busy) return;
		x = round(held.x + (e.clientX - held.px) / cell);
		y = round(held.y + (e.clientY - held.py) / cell);
	}

	// ---- sending it --------------------------------------------------------------------------

	let part = $state(0);
	let stop = false;
	$effect(() => () => {
		stop = true;
	});
	async function send() {
		if (!source || !size || busy) return;
		problem = '';
		busy = true;
		part = 0;
		stop = false;
		try {
			const picture = await sendPicture(
				source,
				{ ...lie },
				resolve('/maps/picture'),
				(n) => (part = n),
				() => stop
			);
			if (!stop) onpicture(picture);
		} catch (err) {
			if (!stop) problem = err instanceof Error ? err.message : 'The picture was not taken.';
		} finally {
			busy = false;
		}
	}
</script>

<div class="line">
	<label>
		Picture
		<input
			type="file"
			accept="image/png,image/jpeg,image/webp"
			disabled={busy || opening}
			onchange={(e) => open(e.currentTarget.files?.[0])}
		/>
	</label>
	{#if opening}<span class="muted" role="status">Opening it …</span>{/if}
</div>
{#if source}
	<fieldset disabled={busy}>
		<div class="line">
			<label>
				The whole picture is
				<input
					type="number"
					min="0.1"
					step="any"
					bind:value={across}
					oninput={wider}
					aria-label="Width of the picture"
				/>
				by
				<input
					type="number"
					min="0.1"
					step="any"
					bind:value={down}
					oninput={higher}
					aria-label="Height of the picture"
				/>
			</label>
			<select
				aria-label="Measured in"
				value={unit}
				onchange={(e) => inUnit(e.currentTarget.value as typeof unit)}
			>
				<option value="squares">squares</option>
				<option value="yards">yards</option>
			</select>
			<label><input type="checkbox" bind:checked={keep} onchange={wider} /> Keep its shape</label>
		</div>
		<div class="line">
			<label>
				Shifted right
				<input type="number" step="0.05" bind:value={x} />
			</label>
			<label>
				and down
				<input type="number" step="0.05" bind:value={y} />
			</label>
			<span class="arrows">
				<button type="button" class="secondary" aria-label="Left" onclick={() => nudge(-0.05, 0)}>
					←
				</button>
				<button type="button" class="secondary" aria-label="Right" onclick={() => nudge(0.05, 0)}>
					→
				</button>
				<button type="button" class="secondary" aria-label="Up" onclick={() => nudge(0, -0.05)}>
					↑
				</button>
				<button type="button" class="secondary" aria-label="Down" onclick={() => nudge(0, 0.05)}>
					↓
				</button>
			</span>
			<label>
				Look closer
				<select bind:value={zoom}>
					<option value={1}>whole map</option>
					<option value={2}>2 times</option>
					<option value={4}>4 times</option>
					<option value={8}>8 times</option>
				</select>
			</label>
		</div>
	</fieldset>
	<div bind:clientWidth={wide}>
		{#if size}
			<div
				class="view"
				bind:this={view}
				style:height="{tall + 2}px"
				onscroll={() => {
					left = view!.scrollLeft;
					top = view!.scrollTop;
				}}
			>
				<div
					class="all"
					role="img"
					aria-label="The picture under the map's squares"
					style:width="{size.w * cell}px"
					style:height="{size.h * cell}px"
					onpointerdown={(e) => {
						if (e.button !== 0) return;
						e.currentTarget.setPointerCapture(e.pointerId);
						held = { px: e.clientX, py: e.clientY, x: x ?? 0, y: y ?? 0 };
					}}
					onpointermove={drag}
					onpointerup={() => (held = undefined)}
					onpointercancel={() => (held = undefined)}
				>
					<canvas bind:this={canvas} style:width="{shown}px" style:height="{tall}px"></canvas>
				</div>
			</div>
		{/if}
	</div>
	<p class="muted">
		{#if size}
			Drag the picture until its own grid, if it has one, meets the red lines. If they drift apart
			across the map, change its size. The map will be {size.w} × {size.h} squares{size.w < w ||
			size.h < h
				? ', and what is painted beyond that is cut off'
				: ''}.
		{:else}
			A map is from 1 to {MAX_SIDE} squares each way.
		{/if}
	</p>
	<div class="line">
		<button type="button" disabled={!size || busy} onclick={send}>Use this picture</button>
		{#if busy}
			<progress max="1" value={part}></progress>
			<span role="status">Sending, {Math.floor(part * 100)}%</span>
			<button type="button" class="link" onclick={() => (stop = true)}>Stop</button>
		{/if}
	</div>
{/if}
{#if problem}<p class="error" role="alert">{problem}</p>{/if}

<style>
	fieldset {
		border: 0;
		margin: 0;
		padding: 0;
		min-width: 0;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
		align-items: center;
		margin-bottom: 0.6rem;
	}
	.line button {
		margin: 0;
	}
	label {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
		margin: 0;
		font-weight: 400;
	}
	input[type='number'] {
		width: 6rem;
	}
	input[type='file'],
	select {
		width: auto;
		max-width: 100%;
	}
	.arrows {
		display: flex;
		gap: 0.25rem;
	}
	.arrows button {
		min-width: 2.5rem;
		min-height: 2.5rem;
		padding: 0;
	}
	.view {
		overflow: auto;
		border: 1px solid var(--rule);
		overscroll-behavior: contain;
	}
	.all {
		cursor: move;
		touch-action: none;
	}
	canvas {
		position: sticky;
		top: 0;
		left: 0;
		display: block;
	}
	p {
		margin: 0.5rem 0;
	}
</style>
