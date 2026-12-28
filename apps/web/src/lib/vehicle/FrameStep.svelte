<script lang="ts">
	import Areas from './Areas.svelte';
	import type { VehicleSession } from './session.svelte.ts';
	import { SIZES } from './words.ts';

	let { s }: { s: VehicleSession } = $props();
	const frame = $derived(
		s.rules.all('vehicle-frame').find((f) => f.minSize <= s.doc.size && s.doc.size <= f.maxSize)
	);
	const forms = $derived(s.rules.all('locomotion'));
	const free = $derived(forms.filter((f) => !s.doc.locomotion.includes(f.id)));
</script>

<h2>Frame</h2>
<label for="v-name">Name</label>
<input id="v-name" bind:value={s.doc.name} maxlength="120" autocomplete="off" />

<label for="v-size">Size</label>
<select id="v-size" bind:value={s.doc.size}>
	{#each SIZES as n (n)}<option value={n}>{n}</option>{/each}
</select>
{#if frame}
	<p class="muted">
		{frame.name} frame, before any Mods: {s.ev.slots.total} Mod slots, Handling {frame.handling},
		Toughness {frame.toughness}, up to {frame.maxArmor} Armor, {frame.wounds} Wounds, room for {frame.crew}.
	</p>
{/if}

<label for="v-moves">How it moves</label>
<select id="v-moves" bind:value={s.doc.locomotion[0]}>
	{#each forms as f (f.id)}
		<option value={f.id} disabled={s.doc.locomotion.slice(1).includes(f.id)}>{f.name}</option>
	{/each}
</select>
{#each s.doc.locomotion.slice(1) as id, i (id)}
	<p class="also">
		Also: {s.rules.name('locomotion', id)}
		<button class="link" type="button" onclick={() => s.doc.locomotion.splice(i + 1, 1)}>
			Take off
		</button>
	</p>
{/each}
{#if s.doc.locomotion.length < 4}
	<select
		aria-label="Add another way to move"
		value=""
		onchange={(e) => {
			if (e.currentTarget.value) s.doc.locomotion.push(e.currentTarget.value);
			e.currentTarget.value = '';
		}}
	>
		<option value="">Add another way to move, at half its Size in slots…</option>
		{#each free as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
	</select>
{/if}

<label for="v-maker">Maker</label>
<input
	id="v-maker"
	value={s.doc.maker ?? ''}
	oninput={(e) => s.put('maker', e.currentTarget.value)}
	maxlength="80"
	autocomplete="off"
/>
<Areas {s} />

<style>
	.also {
		margin: 0.4rem 0;
	}
	select + select,
	.also + select {
		margin-top: 0.5rem;
	}
	p.muted {
		font-size: 0.9rem;
		margin: 0.3rem 0 0;
	}
</style>
