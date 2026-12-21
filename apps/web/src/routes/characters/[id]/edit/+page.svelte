<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Advances from '#lib/builder/Advances.svelte';
	import Attributes from '#lib/builder/Attributes.svelte';
	import { Builder, STEPS } from '#lib/builder/builder.svelte.ts';
	import Concept from '#lib/builder/Concept.svelte';
	import Edges from '#lib/builder/Edges.svelte';
	import Gear from '#lib/builder/Gear.svelte';
	import Hindrances from '#lib/builder/Hindrances.svelte';
	import Review from '#lib/builder/Review.svelte';
	import Sidebar from '#lib/builder/Sidebar.svelte';
	import Skills from '#lib/builder/Skills.svelte';
	import { STATUS_NAMES } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// One builder for one visit: later loads of the same page must not replace unsaved work.
	// svelte-ignore state_referenced_locally
	const b = new Builder(data);

	const PANELS = {
		concept: Concept,
		attributes: Attributes,
		skills: Skills,
		hindrances: Hindrances,
		edges: Edges,
		advances: Advances,
		gear: Gear,
		review: Review
	};
	const Panel = $derived(PANELS[b.step]);
	const index = $derived(STEPS.findIndex((s) => s.id === b.step));
	const creation = ['attributes', 'skills', 'hindrances', 'edges'];

	beforeNavigate((nav) => {
		if (!b.dirty) return;
		// Leaving the site: the browser asks. Leaving the page: ask here.
		if (nav.willUnload || !confirm('Leave without saving your changes?')) nav.cancel();
	});
	async function saveAndClose() {
		if (await b.save()) await goto(resolve('/characters/[id]', { id: b.id }));
	}
</script>

<svelte:head><title>{b.doc.name || 'Unnamed'} · Builder</title></svelte:head>

<div class="wide">
	<div class="bar">
		<a href={resolve('/characters/[id]', { id: b.id })}>Back to the sheet</a>
		<span class="tag">{STATUS_NAMES[b.status]}</span>
		<span class={['message', { error: !!b.message && b.message !== 'Saved.' }]} role="status">
			{b.message === 'Saved.' && b.dirty ? '' : b.message}
			{#if b.dirty && !b.saving}<span class="muted">Unsaved changes</span>{/if}
		</span>
		<button type="button" disabled={!b.dirty || b.saving} onclick={() => b.save()}>
			{b.saving ? 'Saving…' : 'Save'}
		</button>
		<button class="secondary" type="button" disabled={b.saving} onclick={saveAndClose}>
			Save and close
		</button>
	</div>
	{#if b.buildLocked}
		<p class="notice">
			This character is approved, so only gear, notes and descriptions can change. The GM grants
			Advances or reopens it.
		</p>
	{:else if b.creationLocked && creation.includes(b.step)}
		<p class="notice">This part is set; only the GM changes it.</p>
	{/if}

	<nav aria-label="Steps">
		{#each STEPS as s, i (s.id)}
			<button
				type="button"
				class={{ current: b.step === s.id }}
				aria-current={b.step === s.id ? 'step' : undefined}
				onclick={() => (b.step = s.id)}
			>
				{i + 1}. {s.name}
			</button>
		{/each}
	</nav>

	<div class="grid">
		<section class="card panel">
			<Panel {b} />
			<div class="move">
				{#if index > 0}
					<button class="secondary" type="button" onclick={() => (b.step = STEPS[index - 1]!.id)}>
						Back: {STEPS[index - 1]!.name}
					</button>
				{/if}
				{#if index < STEPS.length - 1}
					<button type="button" onclick={() => (b.step = STEPS[index + 1]!.id)}>
						Next: {STEPS[index + 1]!.name}
					</button>
				{/if}
			</div>
		</section>
		<aside class="card" aria-label="The character so far"><Sidebar {b} /></aside>
	</div>
</div>

<style>
	.bar {
		position: sticky;
		top: 0;
		z-index: 2;
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		align-items: center;
		padding: 0.5rem 0;
		background: var(--paper);
	}
	.bar button {
		margin: 0;
	}
	.message {
		flex: 1;
		text-align: right;
	}
	.notice {
		border-left: 3px solid var(--warn);
		padding: 0.4rem 0.8rem;
		margin: 0.25rem 0 0.75rem;
	}
	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		margin-bottom: 0.75rem;
	}
	nav button {
		margin: 0;
		padding: 0.35rem 0.7rem;
		background: none;
		color: var(--ink);
		font-weight: 400;
		border: 1px solid transparent;
	}
	nav button.current {
		background: var(--card);
		border-color: var(--rule);
		font-weight: 700;
	}
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 340px;
		gap: 1rem;
		align-items: start;
	}
	aside {
		position: sticky;
		top: 3.5rem;
		max-height: calc(100vh - 4.5rem);
		overflow-y: auto;
	}
	.panel :global(h2) {
		margin-top: 0;
	}
	.panel :global(button.step) {
		margin: 0;
		width: 2rem;
		padding: 0.15rem 0;
		background: transparent;
		color: var(--accent);
		border: 1px solid var(--accent);
	}
	.move {
		display: flex;
		gap: 0.5rem;
		margin-top: 1rem;
	}
	@media (max-width: 860px) {
		.grid {
			grid-template-columns: minmax(0, 1fr);
		}
		aside {
			position: static;
			max-height: none;
		}
	}
</style>
