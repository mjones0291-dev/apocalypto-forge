<script lang="ts">
	import { MAX_SIDE } from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' });
</script>

<svelte:head><title>Maps · Character Forge</title></svelte:head>

<h1>Maps</h1>
<p class="muted">
	Made here before a fight, and laid out from its page. A fight takes a copy, so a map can be used
	again and again.
</p>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

{#if data.maps.length}
	<section class="card">
		<table>
			<thead><tr><th>Map</th><th>Squares</th><th>Changed</th></tr></thead>
			<tbody>
				{#each data.maps as m (m.id)}
					<tr>
						<td><a href={resolve('/maps/[id]', { id: m.id })}>{m.name}</a></td>
						<td>{m.w} × {m.h}</td>
						<td class="muted">{day(m.updatedAt)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
{/if}

<section class="card">
	<h2>New map</h2>
	<form method="POST" action="?/create" class="row">
		<input
			class="name"
			name="name"
			aria-label="Name of the map"
			placeholder="The ford"
			maxlength="120"
			required
			autocomplete="off"
		/>
		<input
			type="number"
			name="w"
			min="1"
			max={MAX_SIDE * 2}
			value="30"
			required
			aria-label="Width"
		/>
		by
		<input
			type="number"
			name="h"
			min="1"
			max={MAX_SIDE * 2}
			value="20"
			required
			aria-label="Height"
		/>
		<select name="unit" aria-label="Measured in">
			<option value="squares">squares</option>
			<option value="yards">yards</option>
		</select>
		<button type="submit">Create</button>
	</form>
	<p class="muted">
		A square is 2 yards. The largest map is {MAX_SIDE} squares each way. A picture can be put under it
		on its own page.
	</p>
</section>

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}
	.row button {
		margin: 0;
	}
	.row input[type='number'] {
		width: 5.5rem;
	}
	.row select {
		width: auto;
	}
	.name {
		flex: 1 1 12rem;
		width: auto;
	}
	p {
		margin-bottom: 0;
	}
</style>
