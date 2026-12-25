<script lang="ts">
	import {
		currentUnit,
		fits,
		isOut,
		MAX_SIDE,
		picturesSecret,
		type Fight,
		type Paint,
		type Run
	} from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import Board from '#lib/map/Board.svelte';
	import PaintTools from '#lib/map/PaintTools.svelte';
	import { PICTURE_TELLS, type Token, type Tool } from '#lib/map/draw.ts';
	import type { FightRequest } from '#lib/server/fights.ts';

	/** The GM's map of the fight: laid out, painted on, and with everybody on it. */
	let {
		f,
		maps,
		ask,
		busy,
		pick
	}: {
		f: Fight;
		maps: { id: string; name: string; w: number; h: number }[];
		ask: (what: FightRequest) => void;
		busy: boolean;
		/** Look at this one below. */
		pick: (id: string) => void;
	} = $props();

	// ---- choosing one ------------------------------------------------------------------

	let from = $state('');
	let name = $state('');
	let w = $state(30);
	let h = $state(20);
	let unit = $state<'squares' | 'yards'>('squares');
	function lay(e: SubmitEvent) {
		e.preventDefault();
		ask(from ? { type: 'map', id: from } : { type: 'map', blank: { name, w, h, unit } });
	}

	// ---- on it --------------------------------------------------------------------------

	let painting = $state(false);
	let tool = $state<Tool>();
	let paint = $state<Paint>();
	let selected = $state<string>();
	/** Those the next press puts on the map. */
	let placing = $state<string>('');

	const now = $derived(currentUnit(f));
	const tokens = $derived(
		f.combatants.flatMap((c): Token[] =>
			c.at
				? [
						{
							id: c.id,
							name: c.name,
							side: c.side,
							...c.at,
							down: isOut(c.state, c.profile),
							now: c.unit === now?.id,
							unseen: !c.shown
						}
					]
				: []
		)
	);
	/** Those not on it yet, one by one and by the lot. */
	const waiting = $derived(f.combatants.filter((c) => !c.at));
	const lots = $derived(
		f.units
			.map((u) => [u.id, waiting.filter((c) => c.unit === u.id)] as const)
			.filter(([, who]) => who.length > 1)
	);
	const chosen = $derived.by(() => {
		if (placing === 'all') return waiting;
		const lot = lots.find(([unit]) => `unit:${unit}` === placing);
		return lot ? lot[1] : waiting.filter((c) => c.id === placing);
	});
	function put(at: { x: number; y: number }) {
		if (!chosen.length || busy) return false;
		ask({ type: 'place', ids: chosen.map((c) => c.id), at });
		placing = '';
		return true;
	}
	const picked = $derived(f.combatants.find((c) => c.id === selected && c.at));

	const stroke = (runs: Run[]) => paint && ask({ type: 'paint', runs, paint });
	const everywhere = () =>
		f.map && stroke(Array.from({ length: f.map.h }, (_, y): Run => [0, y, f.map!.w]));

	/** Keep it for another fight. */
	let kept = $state('');
	async function keep() {
		kept = '';
		const title = prompt('Save it among your maps as', f.map!.name)?.trim();
		if (!title) return;
		try {
			const res = await fetch(resolve('/maps'), {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ ...f.map, name: title })
			});
			const said = (await res.json().catch(() => null)) as { message?: string } | null;
			kept = res.ok ? `Saved as “${title}”.` : (said?.message ?? 'It was not saved.');
		} catch {
			kept = 'The server did not answer, so it may not be saved.';
		}
	}
</script>

<section class="card" id="map">
	<h2>Map</h2>
	{#if !f.map}
		<form class="line" onsubmit={lay}>
			{#if maps.length}
				<label>
					Fight on
					<select bind:value={from}>
						<option value="">a blank map</option>
						{#each maps as m (m.id)}<option value={m.id}>{m.name}, {m.w} × {m.h}</option>{/each}
					</select>
				</label>
			{/if}
			{#if !from}
				<input
					maxlength="120"
					placeholder="Name, if you like"
					aria-label="Name"
					bind:value={name}
				/>
				<label>
					<input
						type="number"
						min="1"
						max={MAX_SIDE * 2}
						required
						bind:value={w}
						aria-label="Width"
					/>
					by
					<input
						type="number"
						min="1"
						max={MAX_SIDE * 2}
						required
						bind:value={h}
						aria-label="Height"
					/>
				</label>
				<select bind:value={unit} aria-label="Measured in">
					<option value="squares">squares</option>
					<option value="yards">yards</option>
				</select>
			{/if}
			<button type="submit" class="secondary" disabled={busy}>Lay it out</button>
		</form>
		<p class="muted">
			A fight can do without one. A square is 2 yards; the largest map is {MAX_SIDE} squares each way.
			Players see it once you show it to them. For one with a picture, make it under
			<a href={resolve('/maps')}>Maps</a> first.
		</p>
	{:else}
		<div class="line">
			<button
				type="button"
				class={{ secondary: f.mapShown }}
				disabled={busy}
				onclick={() => ask({ type: 'mapseen', on: !f.mapShown })}
			>
				{f.mapShown ? 'Hide the map from players' : 'Show the map to players'}
			</button>
			<button
				type="button"
				class={{ secondary: !painting }}
				aria-pressed={painting}
				onclick={() => (painting = !painting)}
			>
				{painting ? 'Done painting' : 'Paint'}
			</button>
			<button type="button" class="link" onclick={keep}>Save it for other fights</button>
			<button
				type="button"
				class="link"
				disabled={busy}
				onclick={() => {
					if (confirm('Put the map away? Undo brings it back.')) ask({ type: 'map' });
				}}
			>
				Put it away
			</button>
			{#if kept}<span role="status">{kept}</span>{/if}
		</div>

		{#if painting}
			<PaintTools bind:tool bind:paint pictured={Boolean(f.map.picture)} onall={everywhere} />
		{:else if waiting.length}
			<div class="line">
				<label>
					Put on the map
					<select bind:value={placing}>
						<option value="">nobody</option>
						{#if waiting.length > 1}<option value="all">all {waiting.length} not on it</option>{/if}
						{#each lots as [unit, who] (unit)}
							<option value="unit:{unit}">{who.length} × {who[0]!.profile.name}</option>
						{/each}
						{#each waiting as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
					</select>
				</label>
				{#if chosen.length}
					<strong>Press a square{chosen.length > 1 ? ', and they spread out from it' : ''}.</strong>
					<button
						type="button"
						class="link"
						disabled={busy}
						onclick={() => put({ x: Math.floor(f.map!.w / 2), y: Math.floor(f.map!.h / 2) })}
					>
						Put {chosen.length > 1 ? 'them' : 'it'} in the middle
					</button>
				{/if}
			</div>
		{/if}

		{#if picturesSecret(f.map)}
			<p class="warn" role="note">Some squares are not told to players. {PICTURE_TELLS}</p>
		{/if}
		{#key `${f.map.name}|${f.map.w}|${f.map.h}`}
			<Board
				map={f.map}
				tiles={(size, x, y) =>
					resolve('/maps/picture/[id]/[size]/[x]/[y]', {
						id: f.map!.picture!.id,
						size,
						x: String(x),
						y: String(y)
					})}
				{tokens}
				gm
				tool={painting ? tool : undefined}
				bind:selected
				{busy}
				onpaint={stroke}
				ontap={put}
				onmove={(id, at) => ask({ type: 'place', ids: [id], at })}
			>
				{#snippet about(at, who)}
					{#if who && !painting && !(who.x === at.x && who.y === at.y) && fits( f.map!, { ...at, size: who.size } )}
						<button
							type="button"
							class="link"
							disabled={busy}
							onclick={() => ask({ type: 'place', ids: [who.id], at })}
						>
							Move {who.name} here
						</button>
					{/if}
				{/snippet}
			</Board>
		{/key}
		{#if picked && !painting}
			<div class="line">
				<strong>{picked.name}</strong>
				<label>
					Squares across
					<input
						type="number"
						min="1"
						max="20"
						value={picked.at!.size ?? 1}
						disabled={busy}
						onchange={(e) => {
							const size = Number(e.currentTarget.value);
							if (Number.isInteger(size) && size >= 1 && size <= 20)
								ask({ type: 'place', ids: [picked.id], at: { ...picked.at!, size } });
						}}
					/>
				</label>
				<button type="button" class="link" onclick={() => pick(picked.id)}>
					Go to its details
				</button>
				<button
					type="button"
					class="link"
					disabled={busy}
					onclick={() => ask({ type: 'unplace', ids: [picked.id] })}
				>
					Take it off the map
				</button>
			</div>
		{/if}
		{#if tokens.length && !painting}
			<p class="muted">Drag a token to move it, or use the arrow keys once it is picked.</p>
		{/if}
	{/if}
</section>

<style>
	section {
		margin-bottom: 1rem;
		scroll-margin-top: 10.5rem;
	}
	h2 {
		margin: 0 0 0.5rem;
		font-size: 1.2rem;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
		align-items: center;
		margin-bottom: 0.6rem;
	}
	.line > input {
		flex: 1 1 10rem;
		width: auto;
	}
	label {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
		margin: 0;
		font-weight: 400;
	}
	select {
		width: auto;
		max-width: 100%;
	}
	input[type='number'] {
		width: 5rem;
	}
	p {
		margin: 0.5rem 0 0;
	}
	.warn {
		font-weight: 600;
		margin-bottom: 0.5rem;
	}
</style>
