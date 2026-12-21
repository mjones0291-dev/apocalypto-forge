<script lang="ts">
	import { resolve } from '$app/paths';
	import Rich from '#lib/Rich.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let query = $state('');
	const shown = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return data.entries.filter((e) => !q || `${e.name} ${e.compact}`.toLowerCase().includes(q));
	});
	const groups = $derived([...new Set(shown.map((e) => e.group))]);
</script>

<svelte:head><title>Bestiary · Character Forge</title></svelte:head>

<h1>Bestiary</h1>
<p class="muted">
	Section 24's people, creatures and machines, and the ones it cites from the other books. Add one
	to the <a href={resolve('/')}>roster</a> to use it, or to make a variant of it.
</p>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

<section class="card">
	<h2>Start from nothing</h2>
	<form method="POST" action="?/blank" class="new">
		<input
			class="grow"
			name="name"
			aria-label="Name"
			placeholder="Name"
			maxlength="120"
			required
			autocomplete="off"
		/>
		<select name="kind" aria-label="What to make">
			<option value="monster">A monster</option>
			<option value="npc">An NPC, as a finished sheet</option>
			<option value="steps">An NPC, step by step like a player character</option>
		</select>
		<button type="submit">Start building</button>
	</form>
</section>

<input
	type="search"
	bind:value={query}
	placeholder="Search the bestiary: a name, a skill, an ability"
	aria-label="Search the bestiary"
/>

{#each groups as g (g)}
	<h2>{g}</h2>
	{#each shown.filter((e) => e.group === g) as e (e.id)}
		<section class="card entry">
			<p class="block"><Rich text={e.compact} /></p>
			{#each e.differs as d (d)}<p class="differs">{d}</p>{/each}
			<div class="foot">
				<span class="muted">{e.source}</span>
				<form method="POST" action="?/use">
					<input type="hidden" name="id" value={e.id} />
					<button class="secondary" type="submit" aria-label="Add {e.name} to the roster">
						Add to the roster
					</button>
				</form>
			</div>
		</section>
	{/each}
{:else}
	<p class="muted">Nothing here matches.</p>
{/each}

<style>
	section {
		margin-bottom: 1rem;
	}
	section h2 {
		margin-top: 0;
	}
	.new {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.new select {
		width: auto;
		max-width: 100%;
	}
	.new button {
		margin: 0;
	}
	.grow {
		flex: 1 1 200px;
		width: auto;
	}
	.entry {
		padding: 0.8rem 1rem;
		margin-bottom: 0.6rem;
	}
	.block {
		margin: 0;
	}
	.differs {
		margin: 0.4rem 0 0;
		font-size: 0.9rem;
		color: var(--warn);
	}
	.foot {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-top: 0.4rem;
	}
	.foot button {
		margin: 0;
		padding: 0.25rem 0.7rem;
	}
</style>
