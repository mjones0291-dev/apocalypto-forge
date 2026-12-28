<script lang="ts">
	import Issues from '#lib/builder/Issues.svelte';
	import Areas from './Areas.svelte';
	import type { VehicleSession } from './session.svelte.ts';
	import { whole } from './words.ts';

	let { s }: { s: VehicleSession } = $props();
	const STATS = {
		handling: 'Handling',
		speedRating: 'Speed Rating',
		toughness: 'Toughness, with Armor',
		armor: 'Armor',
		wounds: 'Wounds',
		places: 'Places'
	} as const;
	type Stat = keyof typeof STATS;
	const open = $derived(
		(Object.keys(STATS) as Stat[]).filter((k) => !s.doc.overrides.some((o) => o.stat === k))
	);
</script>

<h2>Review</h2>
{#if s.ev.issues.length}<Issues issues={s.ev.issues} />{:else}<p>Nothing to remark on.</p>{/if}

{#if s.locked}<Areas {s} />{:else}
	<label for="v-mv">MV</label>
	<input
		id="v-mv"
		class="num"
		type="number"
		min="0"
		max="1000"
		value={s.doc.mv ?? ''}
		onchange={(e) => {
			if (e.currentTarget.value === '') delete s.doc.mv;
			else s.doc.mv = whole(e, 0, 1000);
		}}
	/>
	{@render words('dimensions', 'Dimensions', 300, 1)}
	{@render words('concept', 'What it is for', 2000, 3)}
{/if}
{@render words('appearance', 'Appearance', 5000, 4)}
{@render words('notes', 'Notes', 10000, 5)}
<p class="muted">
	If the design is shared, other players see its profile and slot table, and none of these words.
</p>

{#if s.gm}
	<h3>Figures you keep against the rules</h3>
	{#each s.doc.overrides as o, i (o.stat)}
		<div class="add item">
			<strong>{STATS[o.stat]}</strong>
			<input
				class="num"
				type="number"
				min="-20"
				max="1000"
				aria-label="{STATS[o.stat]} is"
				value={o.value}
				onchange={(e) => (o.value = whole(e, -20, 1000))}
			/>
			<input
				class="grow"
				bind:value={o.reason}
				maxlength="300"
				placeholder="Why"
				aria-label="Why"
			/>
			<button class="link" type="button" onclick={() => s.doc.overrides.splice(i, 1)}>
				Remove
			</button>
		</div>
	{/each}
	{#if open.length}
		<select
			aria-label="Keep a figure"
			value=""
			onchange={(e) => {
				const stat = e.currentTarget.value as Stat | '';
				if (stat) s.doc.overrides.push({ stat, value: s.ev.derived[stat], reason: '' });
				e.currentTarget.value = '';
			}}
		>
			<option value="">Keep a figure…</option>
			{#each open as k (k)}<option value={k}>{STATS[k]}</option>{/each}
		</select>
	{/if}
{/if}

{#snippet words(
	field: 'dimensions' | 'concept' | 'appearance' | 'notes',
	label: string,
	max: number,
	rows: number
)}
	<label for="v-{field}">{label}</label>
	<textarea
		id="v-{field}"
		maxlength={max}
		{rows}
		value={s.doc[field] ?? ''}
		oninput={(e) => s.put(field, e.currentTarget.value)}></textarea>
{/snippet}

<style>
	.item {
		margin-bottom: 0.4rem;
	}
	p.muted {
		font-size: 0.9rem;
	}
</style>
