<script lang="ts">
	/** Many entries shared or hidden at once. Nothing changes until it is saved. */
	import { resolve } from '$app/paths';
	import { treeOf, type Branch } from '#lib/world.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type Listed = PageProps['data']['entries'][number];
	const told = $derived(data.entries.filter((e) => e.told).map((e) => e.id));
	const were = $derived(data.entries.filter((e) => e.shared).map((e) => e.id));
	/**
	 * For one entry with what lies in it, that entry and all that players can read about start ticked. For the
	 * whole world the ticks start as things stand.
	 */
	let ticked = $derived(data.top ? [...new Set([data.top.id, ...were, ...told])] : were);
	const more = $derived(ticked.filter((id) => !were.includes(id)).length);
	const fewer = $derived(were.filter((id) => !ticked.includes(id)).length);

	const inside = (b: Branch<Listed>): Listed[] => [b.entry, ...b.children.flatMap(inside)];
	function tickBranch(b: Branch<Listed>) {
		const ids = inside(b)
			.filter((e) => e.told)
			.map((e) => e.id);
		ticked = [...new Set([...ticked, ...ids])];
	}
	function clearBranch(b: Branch<Listed>) {
		const ids = inside(b).map((e) => e.id);
		ticked = ticked.filter((id) => !ids.includes(id));
	}

	const sections = $derived(
		(['place', 'organization'] as const).map((kind) => ({
			kind,
			title: kind === 'place' ? 'Places' : 'Organizations',
			tree: treeOf(data.entries.filter((e) => e.kind === kind))
		}))
	);
</script>

<svelte:head><title>Choose what players see · Character Forge</title></svelte:head>

{#snippet branch(b: Branch<Listed>)}
	{@const e = b.entry}
	<li>
		<div class="line">
			<label>
				<input type="checkbox" name="share" value={e.id} bind:group={ticked} />
				<span>{e.name}</span>
			</label>
			{#if e.type}<span class="muted">{e.type}</span>{/if}
			{#if e.shared}<span class="tag open">Players see it</span>{/if}
			{#if !e.told}<span class="tag gm">Nothing written for players</span>{/if}
			{#if b.children.length}
				<span class="acts">
					<button
						class="link"
						type="button"
						onclick={() => tickBranch(b)}
						aria-label="Tick {e.name} and what lies in it"
					>
						Tick all in it
					</button>
					<button
						class="link"
						type="button"
						onclick={() => clearBranch(b)}
						aria-label="Clear {e.name} and what lies in it"
					>
						Clear
					</button>
				</span>
			{/if}
		</div>
		{#if b.children.length}
			<ul>
				{#each b.children as c (c.entry.id)}{@render branch(c)}{/each}
			</ul>
		{/if}
	</li>
{/snippet}

{#snippet back(words?: string)}
	{#if data.top}<a href={resolve('/world/[id]', { id: data.top.id })}>{words ?? data.top.name}</a>
	{:else}<a href={resolve('/world')}>{words ?? 'The world'}</a>{/if}
{/snippet}

<p>{@render back()}</p>
<h1>Choose what players see</h1>
<p>
	Players see what is ticked once you save: its name, type and description, and what you have marked
	shared on its own page. They never see your notes.
</p>
<p class="muted">
	Where nothing is written for players, they would learn the name and no more. Those stay unticked
	unless you tick them yourself.
</p>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

<form method="POST">
	{#each data.entries as e (e.id)}
		<input type="hidden" name="listed" value={e.id} />
		{#if e.shared}<input type="hidden" name="were" value={e.id} />{/if}
	{/each}
	{#each sections as s (s.kind)}
		{#if s.tree.length}
			<section class="card">
				{#if !data.top}<h2>{s.title}</h2>{/if}
				<ul class="top">
					{#each s.tree as b (b.entry.id)}{@render branch(b)}{/each}
				</ul>
			</section>
		{/if}
	{/each}
	<div class="save">
		<button type="submit" disabled={!more && !fewer}>Save</button>
		<span role="status">
			{#if more || fewer}
				{[more ? `Share ${more} more` : '', fewer ? `hide ${fewer}` : '']
					.filter(Boolean)
					.join(', ')
					.replace(/^h/, 'H')}.
			{:else}Nothing to change.{/if}
		</span>
		{@render back('Cancel')}
	</div>
</form>

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	ul {
		list-style: none;
		padding-left: 1.5rem;
		margin: 0;
	}
	ul.top {
		padding-left: 0;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.6rem;
		padding: 0.2rem 0;
	}
	label {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		margin: 0;
		font-weight: normal;
	}
	.acts {
		display: flex;
		gap: 0.75rem;
	}
	.save {
		position: sticky;
		bottom: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
		align-items: center;
		padding: 0.75rem 0;
		background: var(--paper);
	}
	.save button {
		margin: 0;
	}
</style>
