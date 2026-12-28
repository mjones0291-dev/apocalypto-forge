<script lang="ts">
	import type { VehicleSession } from './session.svelte.ts';
	import { whole } from './words.ts';

	let { s }: { s: VehicleSession } = $props();
	const loads = $derived(s.rules.all('vehicle-load'));
	const slots = $derived(Array.from({ length: s.doc.loadSlots }, (_, i) => i));
	const name = (id: string) => s.rules.name('vehicle-load', id);
</script>

<h2>Loads{s.locked ? '' : ' and crew'}</h2>
{#if !s.locked}
	<p class="muted">
		Load slots hold what changes from one journey to the next. The GM approves the list of loads
		with the design; after that, what is aboard is its owner's to choose.
	</p>
	<label for="v-slots">Load slots</label>
	<input
		id="v-slots"
		class="num"
		type="number"
		min="0"
		max="80"
		value={s.doc.loadSlots}
		onchange={(e) => s.setLoadSlots(whole(e, 0, 80))}
	/>
	{#if s.doc.loadSlots}
		<h3>Loads it can take</h3>
		{#each loads as l (l.id)}
			<div>
				<label class="check">
					<input
						type="checkbox"
						checked={s.doc.loadOptions.includes(l.id)}
						onchange={(e) => s.setLoadOption(l.id, e.currentTarget.checked)}
					/>
					{l.name}
					{#if l.access === 'gm'}<span class="tag gm">Ask the GM</span>{/if}
				</label>
			</div>
		{/each}
	{/if}
{/if}
{#if s.doc.loadSlots}
	<h3>Aboard now</h3>
	{#each slots as i (i)}
		{#if i <= s.doc.loads.length}
			<select
				aria-label="Load slot {i + 1}"
				value={s.doc.loads[i] ?? ''}
				onchange={(e) => s.setLoad(i, e.currentTarget.value)}
			>
				<option value="">Empty</option>
				{#each s.doc.loadOptions as id (id)}<option value={id}>{name(id)}</option>{/each}
			</select>
		{/if}
	{/each}
	{#if !s.doc.loadOptions.length}<p class="muted">Choose first what it can take.</p>{/if}
{:else if s.locked}
	<p class="muted">This design has no load slots.</p>
{/if}

{#if !s.locked}
	<h3>Crew</h3>
	<div class="pair">
		<label>
			Crew
			<input
				class="num"
				type="number"
				min="0"
				max="1000"
				value={s.doc.crew.operators}
				onchange={(e) => (s.doc.crew.operators = whole(e, 0, 1000))}
			/>
		</label>
		<label>
			Passengers
			<input
				class="num"
				type="number"
				min="0"
				max="5000"
				value={s.doc.crew.passengers}
				onchange={(e) => (s.doc.crew.passengers = whole(e, 0, 5000))}
			/>
		</label>
		<span class="muted">Room for {s.ev.derived.places} in all.</span>
	</div>

	<h3>Other equipment</h3>
	<p class="muted">Anything no list has, at the slots the GM agrees to.</p>
	{#each s.doc.equipment as e, i (i)}
		<div class="add item">
			<input class="grow" bind:value={e.name} maxlength="80" aria-label="Equipment" />
			<input
				class="num"
				type="number"
				min="0"
				max="80"
				aria-label="Slots for {e.name || 'it'}"
				value={e.slots}
				onchange={(ev) => (e.slots = whole(ev, 0, 80))}
			/>
			<span class="muted">slots</span>
			<button class="link" type="button" onclick={() => s.doc.equipment.splice(i, 1)}>
				Remove
			</button>
		</div>
	{/each}
	{#if s.doc.equipment.length < 20}
		<button
			class="secondary"
			type="button"
			onclick={() => s.doc.equipment.push({ name: '', slots: 1 })}
		>
			Add equipment
		</button>
	{/if}
{/if}

<style>
	select {
		margin-bottom: 0.5rem;
	}
	h3 {
		margin: 1.25rem 0 0.4rem;
	}
	p.muted {
		font-size: 0.9rem;
		margin: 0 0 0.4rem;
	}
	.pair {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem;
		align-items: end;
	}
	.pair label {
		margin: 0;
	}
	.item {
		margin-bottom: 0.4rem;
	}
</style>
