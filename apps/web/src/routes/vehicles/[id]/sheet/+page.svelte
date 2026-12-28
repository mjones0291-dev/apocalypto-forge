<script lang="ts">
	import { resolve } from '$app/paths';
	import { STATUS_NAMES } from '#lib/format.ts';
	import Profile from '#lib/vehicle/Profile.svelte';
	import Worksheet from '#lib/vehicle/Worksheet.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const s = $derived(data.sheet);
	const words = $derived(s.words);
	const hasWords = $derived(
		!!words && !!(words.dimensions || words.concept || words.appearance || words.notes)
	);
	let withWords = $state(true);
	let withWeight = $state(true);
</script>

<svelte:head><title>{s.profile.name} · Vehicle sheet</title></svelte:head>

<div class="tools">
	<a href={resolve('/vehicles/[id]', { id: s.id })}>Back to {s.profile.name}</a>
	{#if hasWords}
		<label>
			<input type="checkbox" bind:checked={withWords} /> Print the description and notes
		</label>
	{/if}
	{#if s.worksheet}
		<label><input type="checkbox" bind:checked={withWeight} /> Print weight and range</label>
	{/if}
	<button type="button" onclick={() => window.print()}>Print</button>
</div>

<article class="sheet">
	<header>
		<h1>{s.profile.name}</h1>
		<p>
			{[s.ownerName, s.status === 'approved' ? '' : STATUS_NAMES[s.status]]
				.filter(Boolean)
				.join(' · ')}
		</p>
	</header>

	<Profile p={s.profile} />

	{#if s.loadOptions?.length}
		<p><strong>Can be loaded with:</strong> {s.loadOptions.join(', ')}.</p>
	{/if}
	<p class="wounds">
		<strong>Wounds</strong>
		<span role="img" aria-label="{s.wounds} Wounds">
			{#each { length: s.wounds }, i (i)}<span class="box"></span>{/each}
		</span>
	</p>

	{#if s.worksheet && withWeight}
		<h3>Weight and range</h3>
		<Worksheet w={s.worksheet} />
	{/if}

	{#if words && hasWords && withWords}
		<section>
			{#if words.dimensions}<p><strong>Dimensions:</strong> {words.dimensions}</p>{/if}
			{#if words.concept}<p class="pre">{words.concept}</p>{/if}
			{#if words.appearance}
				<p class="pre"><strong>Appearance:</strong> {words.appearance}</p>
			{/if}
			{#if words.notes}<p class="pre"><strong>Notes:</strong> {words.notes}</p>{/if}
		</section>
	{/if}
</article>

<style>
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.25rem;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 1rem;
	}
	.tools label {
		margin: 0;
		font-weight: 400;
		flex: 1;
	}
	.tools button {
		margin: 0;
	}
	.sheet {
		background: #fff;
		color: #111;
		border: 1px solid var(--rule);
		padding: 1.5rem;
		font-size: 0.9rem;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	header {
		border-bottom: 2px solid #111;
		margin-bottom: 0.75rem;
	}
	h1 {
		margin: 0;
		font-size: 1.6rem;
	}
	p {
		margin: 0 0 0.4rem;
	}
	.sheet > :global(.scroll),
	.sheet > :global(.both) {
		margin-bottom: 0.5rem;
	}
	.wounds span {
		display: inline-flex;
		gap: 0.25rem;
		vertical-align: middle;
	}
	.box {
		width: 1.05rem;
		height: 1.05rem;
		border: 1.5px solid #111;
		border-radius: 3px;
	}
	.pre {
		white-space: pre-wrap;
	}
	/* The tables size themselves to the page; here they follow the sheet, so that it prints on one. */
	.sheet :global(table) {
		font-size: 1em;
	}
	.sheet :global(th),
	.sheet :global(td) {
		padding: 0.15rem 0.35rem;
		overflow-wrap: normal;
	}
	.sheet :global(tr) {
		break-inside: avoid;
	}
	.sheet :global(h3) {
		margin: 0.75rem 0 0.25rem;
		break-after: avoid;
	}
	@media (max-width: 600px) {
		.sheet {
			padding: 0.75rem;
		}
	}
	@media print {
		@page {
			margin: 0.45in;
		}
		.tools {
			display: none;
		}
		.sheet {
			border: 0;
			padding: 0;
			font-size: 9pt;
			line-height: 1.25;
		}
		.sheet :global(.scroll) {
			overflow: visible;
		}
		.sheet :global(dl) {
			gap: 0.4rem 1rem;
		}
		.sheet :global(th),
		.sheet :global(td) {
			padding-block: 0.05rem;
		}
		.sheet :global(.tag) {
			padding-block: 0;
			font-size: 0.8em;
			line-height: 1.1;
		}
	}
</style>
