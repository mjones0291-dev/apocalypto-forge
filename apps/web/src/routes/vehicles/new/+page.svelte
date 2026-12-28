<script lang="ts">
	import { resolve } from '$app/paths';
	import { SIZES } from '#lib/vehicle/words.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const gm = $derived(data.user?.role === 'gm');
</script>

<svelte:head><title>New vehicle · Character Forge</title></svelte:head>

<p><a href={resolve('/vehicles')}>Vehicles</a></p>
<h1>New vehicle</h1>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

<div class="columns">
	<section class="card">
		<h2>From a bare frame</h2>
		<p class="muted">
			A vehicle already in the rules is used as it stands there, and not redesigned.
		</p>
		<form method="POST" action="?/frame">
			<label for="name">Name</label>
			<input id="name" name="name" maxlength="120" required autocomplete="off" />
			<label for="size">Size</label>
			<select id="size" name="size">
				{#each SIZES as n (n)}<option value={n} selected={n === 5}>{n}</option>{/each}
			</select>
			<label for="locomotion">How it moves</label>
			<select id="locomotion" name="locomotion">
				{#each data.locomotion as l (l.id)}
					<option value={l.id} selected={l.id === 'wheeled'}>{l.name}</option>
				{/each}
			</select>
			<button type="submit">Start the design</button>
		</form>
	</section>
	{#if data.vehicles.length}
		<section class="card">
			<h2>From a copy</h2>
			<p class="muted">
				{gm
					? 'The copy is yours, and keeps its advanced areas.'
					: 'The copy is yours, as a draft. What the GM granted or approved is asked for again.'}
			</p>
			<form method="POST" action="?/copy">
				<label for="from">Copy of</label>
				<select id="from" name="from">
					{#each data.vehicles as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
				</select>
				<label for="copy-name">Name</label>
				<input
					id="copy-name"
					name="name"
					maxlength="120"
					autocomplete="off"
					placeholder="As it is, with (copy)"
				/>
				<button type="submit">Copy it</button>
			</form>
		</section>
	{/if}
</div>

<style>
	h2 {
		margin-top: 0;
	}
	.columns {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 1rem;
		align-items: start;
	}
</style>
