<script lang="ts">
	import { resolve } from '$app/paths';
	import { treeOf, type Branch } from '#lib/world.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type Listed = PageProps['data']['entries'][number];
	const as = $derived(data.asPlayer ? '?as=player' : '');
	const sections = $derived(
		(['place', 'organization'] as const).map((kind) => ({
			kind,
			title: kind === 'place' ? 'Places' : 'Organizations',
			tree: treeOf(data.entries.filter((e) => e.kind === kind))
		}))
	);
</script>

<svelte:head><title>World · Character Forge</title></svelte:head>

{#snippet branch(b: Branch<Listed>)}
	<li>
		<a href="{resolve('/world/[id]', { id: b.entry.id })}{as}">{b.entry.name}</a>
		{#if b.entry.type}<span class="muted">{b.entry.type}</span>{/if}
		{#if b.entry.shared}<span class="tag open">Players see it</span>{/if}
		{#if b.children.length}
			<ul>
				{#each b.children as c (c.entry.id)}{@render branch(c)}{/each}
			</ul>
		{/if}
	</li>
{/snippet}

<h1>World</h1>
{#if data.asPlayer}
	<p class="card notice">
		This is what players see. <a href={resolve('/world')}>Back to your own view</a>
	</p>
{:else if data.gm}
	<p class="muted">
		The campaign's places and organizations. Only you see an entry until you share it.
		<a href="{resolve('/world')}?as=player">See as a player</a> ·
		<a href={resolve('/world/share')}>Choose what players see</a> ·
		<a href={resolve('/gm/world/import')}>Bring in a file</a>
	</p>
{:else}
	<p class="muted">The places and organizations the GM has told you of.</p>
{/if}
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

{#if data.sheets.length}
	<p>
		Community sheets:
		{#each data.sheets as s, i (s.id)}{i ? ', ' : ''}<a
				href="{resolve('/world/[id]/community', { id: s.id })}{as}"
			>
				{s.name}
			</a>{/each}
	</p>
{/if}

{#if data.any}
	<form method="GET" class="row" role="search">
		{#if data.asPlayer}<input type="hidden" name="as" value="player" />{/if}
		<input
			type="search"
			name="q"
			value={data.q}
			aria-label="Search the world"
			placeholder="Search"
		/>
		<button class="secondary" type="submit">Search</button>
		{#if data.q}<a href="{resolve('/world')}{as}">Show all</a>{/if}
	</form>
	{#if data.q && !data.entries.length}<p>Nothing has “{data.q}” in it.</p>{/if}
	{#each sections as s (s.kind)}
		{#if s.tree.length}
			<section class="card">
				<h2>{s.title}</h2>
				<ul class="top">
					{#each s.tree as b (b.entry.id)}{@render branch(b)}{/each}
				</ul>
			</section>
		{/if}
	{/each}
{:else}
	<p class="card">Nothing here yet.</p>
{/if}

{#if data.gm && !data.asPlayer}
	<section class="card">
		<h2>New entry</h2>
		<form method="POST" action="?/create" class="row">
			<select name="kind" aria-label="What it is">
				<option value="place">Place</option>
				<option value="organization">Organization</option>
			</select>
			<input
				name="name"
				aria-label="Its name"
				placeholder="Name"
				maxlength="120"
				required
				autocomplete="off"
			/>
			<button type="submit">Create</button>
		</form>
	</section>

	{#if data.removed.length}
		<details>
			<summary>Removed ({data.removed.length})</summary>
			<ul>
				{#each data.removed as r (r.id)}
					<li>
						{r.name}
						<form method="POST" action="?/restore" class="inline">
							<input type="hidden" name="id" value={r.id} />
							<button class="link" type="submit" aria-label="Bring back {r.name}">
								Bring back
							</button>
						</form>
					</li>
				{/each}
			</ul>
		</details>
	{/if}
{/if}

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	ul {
		padding-left: 1.25rem;
		margin: 0.15rem 0;
	}
	ul.top {
		list-style: none;
		padding-left: 0;
	}
	ul.top > :global(li) {
		padding: 0.3rem 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-bottom: 1rem;
	}
	.card .row {
		margin-bottom: 0;
	}
	.row input {
		flex: 1 1 12rem;
		width: auto;
	}
	.row select {
		width: auto;
	}
	.row button {
		margin: 0;
	}
</style>
