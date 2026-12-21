<script lang="ts">
	import { resolve } from '$app/paths';
	import Rich from '#lib/Rich.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const r = $derived(data.request);
	let settings: HTMLFormElement;
	const show = () => settings.requestSubmit();
</script>

<svelte:head><title>Generate a squad · Character Forge</title></svelte:head>

<h1>Generate a squad</h1>
<p class="muted">
	One stat block for each kind of member, and how many share it. Saving puts the sheets on the
	roster and in a <a href={resolve('/groups')}>group</a>. For one at a time,
	<a href={resolve('/generate')}>generate a character</a>.
</p>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

<form method="GET" class="card settings" bind:this={settings}>
	<div class="grow">
		<label for="squad">Squad</label>
		<select id="squad" name="squad" value={r.squad} onchange={show}>
			{#each data.squads as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
		</select>
	</div>
	<div>
		<label for="more">Extra Advances each</label>
		<select id="more" name="more" value={String(r.more)} onchange={show}>
			<option value="0">None: as printed</option>
			{#each [1, 2, 4, 8, 12] as n (n)}<option value={String(n)}>{n} more</option>{/each}
			{#if ![0, 1, 2, 4, 8, 12].includes(r.more)}
				<option value={String(r.more)}>{r.more} more</option>
			{/if}
		</select>
	</div>
	<div class="grow">
		<label for="seed">Seed</label>
		<input id="seed" name="seed" value={r.seed} maxlength="100" autocomplete="off" />
	</div>
	<button class="secondary" type="submit">Show this seed</button>
	<button type="submit" name="roll" value="1">Roll again</button>
	<p class="muted summary">{r.summary}</p>
</form>

<section class="card" aria-live="polite">
	<h2>{data.name}</h2>
	{#each data.members as m, i (i)}
		<div class="member">
			<p><strong>{m.count} ×</strong> <Rich text={m.block} /></p>
			{#if m.concept}<p class="muted">{m.concept}</p>{/if}
		</div>
	{/each}
	<form method="POST" action="?/save&{data.query}">
		<button type="submit">Save the squad</button>
	</form>
</section>

<style>
	.card {
		margin-bottom: 1rem;
	}
	.settings {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
		align-items: end;
	}
	.settings label,
	.settings button {
		margin-top: 0;
	}
	.grow {
		flex: 1 1 200px;
	}
	.summary {
		flex: 1 1 100%;
		margin: 0;
	}
	h2 {
		margin-top: 0;
	}
	.member {
		border-top: 1px solid var(--rule);
		padding: 0.5rem 0;
	}
	.member p {
		margin: 0.2rem 0;
	}
</style>
