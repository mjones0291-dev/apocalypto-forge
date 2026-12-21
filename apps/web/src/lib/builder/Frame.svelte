<script lang="ts" generics="Id extends string">
	/** The builders' common page: the save bar, the steps, the panel and what the sheet says so far. */
	import type { Snippet } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { STATUS_NAMES } from '#lib/format.ts';
	import type { EditSession } from './session.svelte.ts';

	let {
		s,
		steps,
		step = $bindable(),
		notice,
		children,
		sidebar
	}: {
		s: EditSession;
		steps: readonly { id: Id; name: string }[];
		step: Id;
		notice?: string;
		children: Snippet;
		sidebar: Snippet;
	} = $props();

	const index = $derived(steps.findIndex((x) => x.id === step));

	beforeNavigate((nav) => {
		if (!s.dirty) return;
		// Leaving the site: the browser asks. Leaving the page: ask here.
		if (nav.willUnload || !confirm('Leave without saving your changes?')) nav.cancel();
	});
	async function saveAndClose() {
		if (await s.save()) await goto(resolve('/characters/[id]', { id: s.id }));
	}
</script>

<svelte:head><title>{s.doc.name || 'Unnamed'} · Builder</title></svelte:head>

<div class="wide">
	<div class="bar">
		<a href={resolve('/characters/[id]', { id: s.id })}>Back to the sheet</a>
		{#if !s.loose}<span class="tag">{STATUS_NAMES[s.status]}</span>{/if}
		<span class={['message', { error: !!s.message && s.message !== 'Saved.' }]} role="status">
			{s.message === 'Saved.' && s.dirty ? '' : s.message}
			{#if s.dirty && !s.saving}<span class="muted">Unsaved changes</span>{/if}
		</span>
		<button type="button" disabled={!s.dirty || s.saving} onclick={() => s.save()}>
			{s.saving ? 'Saving…' : 'Save'}
		</button>
		<button class="secondary" type="button" disabled={s.saving} onclick={saveAndClose}>
			Save and close
		</button>
	</div>
	{#if notice}<p class="notice">{notice}</p>{/if}

	<nav aria-label="Steps">
		{#each steps as x, i (x.id)}
			<button
				type="button"
				class={{ current: step === x.id }}
				aria-current={step === x.id ? 'step' : undefined}
				onclick={() => (step = x.id)}
			>
				{i + 1}. {x.name}
			</button>
		{/each}
	</nav>

	<div class="grid">
		<section class="card panel">
			{@render children()}
			<div class="move">
				{#if index > 0}
					<button class="secondary" type="button" onclick={() => (step = steps[index - 1]!.id)}>
						Back: {steps[index - 1]!.name}
					</button>
				{/if}
				{#if index < steps.length - 1}
					<button type="button" onclick={() => (step = steps[index + 1]!.id)}>
						Next: {steps[index + 1]!.name}
					</button>
				{/if}
			</div>
		</section>
		<aside class="card" aria-label="The character so far">{@render sidebar()}</aside>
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
	/* Something chosen, with its details: an Edge, a Hindrance, an ability. */
	.panel :global(.taken) {
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		background: #fff;
		padding: 0.6rem 0.8rem;
		margin-bottom: 0.5rem;
	}
	.panel :global(.taken p) {
		margin: 0.25rem 0 0.4rem;
		font-size: 0.9rem;
	}
	.panel :global(.taken .head) {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		align-items: center;
	}
	.panel :global(.taken .head button) {
		margin-left: auto;
	}
	.panel :global(.taken .head button ~ button) {
		margin-left: 0;
	}
	.panel :global(.taken .head select) {
		width: auto;
		padding: 0.2rem 0.4rem;
	}
	/* A row of small fields and a button that adds what they say. */
	.panel :global(.add) {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}
	.panel :global(.add select),
	.panel :global(.add input:not([type='checkbox'])) {
		width: auto;
	}
	.panel :global(.add button) {
		margin: 0;
	}
	.panel :global(.add .grow) {
		flex: 1 1 200px;
	}
	.panel :global(input.num) {
		width: 5rem;
	}
	.panel :global(label.check) {
		display: inline-flex;
		gap: 0.4rem;
		align-items: center;
		font-weight: 400;
		margin: 0.4rem 1rem 0 0;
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
