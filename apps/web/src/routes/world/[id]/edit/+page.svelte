<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { TYPES } from '#lib/world.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// The form is the GM's to change from here on; what the page was opened with only starts it off.
	// svelte-ignore state_referenced_locally
	const entry = data.entry;
	let n = 0;
	let facts = $state(entry.facts.map((f) => ({ ...f, key: n++ })));
	const lost = $derived(
		entry.parentId !== undefined && !data.parents.some((p) => p.id === entry.parentId)
	);
</script>

<svelte:head><title>Edit {entry.name} · Character Forge</title></svelte:head>

<p><a href={resolve('/world/[id]', { id: entry.id })}>Back without saving</a></p>
<h1>Edit {entry.name}</h1>

<!-- Sent in the background, so that a refusal does not lose what was typed. -->
<form method="POST" use:enhance>
	<input type="hidden" name="revision" value={entry.revision} />
	<label for="name">Name</label>
	<input id="name" name="name" maxlength="120" required value={entry.name} autocomplete="off" />

	<div class="pair">
		<div>
			<label for="type">Type</label>
			<input
				id="type"
				name="type"
				maxlength="60"
				list="types"
				value={entry.type}
				autocomplete="off"
			/>
			<datalist id="types">
				{#each TYPES[entry.kind] as t (t)}<option value={t}></option>{/each}
			</datalist>
		</div>
		<div>
			<label for="parent">Part of</label>
			<select id="parent" name="parent" value={entry.parentId ?? ''}>
				<option value="">Nothing else</option>
				{#if lost}<option value={entry.parentId}>One that has been removed</option>{/if}
				{#each data.parents as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
			</select>
		</div>
	</div>

	<label for="description">Description</label>
	<p class="muted small" id="description-hint">
		{entry.shared
			? 'Players see this as soon as you save.'
			: 'Players see this once you share the entry.'}
	</p>
	<textarea
		id="description"
		name="description"
		rows="8"
		maxlength="20000"
		aria-describedby="description-hint"
		value={entry.description}></textarea>

	<fieldset>
		<legend>Figures</legend>
		<p class="muted small">
			Population, stores, a leader's name. Each is yours alone unless shared.
		</p>
		{#each facts as f, i (f.key)}
			<div class="fact">
				<input
					name="label"
					maxlength="60"
					bind:value={f.label}
					placeholder="Population"
					aria-label="Figure {i + 1}"
				/>
				<input
					name="value"
					maxlength="300"
					bind:value={f.value}
					placeholder="650"
					aria-label="Figure {i + 1}, what it is"
				/>
				<input type="hidden" name="shown" value={f.shared ? 'yes' : 'no'} />
				<label class="tick"><input type="checkbox" bind:checked={f.shared} /> Shared</label>
				<button
					class="link"
					type="button"
					aria-label="Remove figure {i + 1}"
					onclick={() => facts.splice(i, 1)}
				>
					Remove
				</button>
			</div>
		{/each}
		{#if facts.length < 60}
			<button
				class="secondary"
				type="button"
				onclick={() => facts.push({ label: '', value: '', shared: false, key: n++ })}
			>
				Add a figure
			</button>
		{/if}
	</fieldset>

	<label for="gmNotes">Your notes</label>
	<p class="muted small" id="notes-hint">Players never see these.</p>
	<textarea
		id="gmNotes"
		name="gmNotes"
		rows="12"
		maxlength="60000"
		aria-describedby="notes-hint"
		value={entry.gmNotes}></textarea>

	{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
	<button type="submit">Save</button>
</form>

<style>
	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 0 1rem;
	}
	.small {
		font-size: 0.9rem;
		margin: 0 0 0.25rem;
	}
	fieldset {
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		margin: 1rem 0 0;
	}
	legend {
		font-weight: 600;
		font-size: 0.9rem;
	}
	.fact {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-top: 0.5rem;
	}
	.fact > input {
		flex: 1 1 9rem;
		width: auto;
	}
	.tick {
		margin: 0;
		font-weight: normal;
	}
</style>
