<script lang="ts">
	/** An NPC or monster as a finished sheet: set any number, and see what the rules make of it. */
	import { statBlock } from '@sw-char/engine';
	import Rich from '#lib/Rich.svelte';
	import Abilities from './Abilities.svelte';
	import Frame from './Frame.svelte';
	import Gear from './Gear.svelte';
	import Implants from './Implants.svelte';
	import Issues from './Issues.svelte';
	import Overrides from './Overrides.svelte';
	import type { SessionData } from './session.svelte.ts';
	import { SHEET_STEPS, SheetBuilder } from './sheet.svelte.ts';
	import SheetBasics from './SheetBasics.svelte';
	import SheetEdges from './SheetEdges.svelte';
	import SheetSkills from './SheetSkills.svelte';

	let { data }: { data: SessionData } = $props();

	// One builder for one visit: later loads of the same page must not replace unsaved work.
	// svelte-ignore state_referenced_locally
	const b = new SheetBuilder(data);

	const block = $derived(statBlock(b.snap, b.ev, b.rules));
</script>

<Frame s={b} steps={SHEET_STEPS} bind:step={b.step}>
	{#if b.step === 'basics'}
		<SheetBasics {b} />
	{:else if b.step === 'skills'}
		<SheetSkills {b} />
	{:else if b.step === 'abilities'}
		<h2>Special Abilities</h2>
		<p class="muted">
			Size, Armor, Undead and the rest change Toughness and Pace as you add them (SWADE p. 175).
		</p>
		<Abilities {b} />
	{:else if b.step === 'edges'}
		<SheetEdges {b} />
	{:else if b.step === 'gear'}
		<Gear {b} />
	{:else}
		<h2>Implants</h2>
		<Implants {b} />
		<h2 class="next">Numbers kept against the rules</h2>
		<Overrides {b} />
	{/if}
	{#snippet sidebar()}
		<h2>{b.doc.name || 'Unnamed'}</h2>
		<div class="block">
			{#each block.lines as line (line.key)}<p><Rich text={line.text} /></p>{/each}
		</div>
		{#if b.ev.issues.length}
			<h3>Rules check</h3>
			<Issues issues={b.ev.issues} />
		{:else}
			<p class="good">Nothing here breaks a rule.</p>
		{/if}
	{/snippet}
</Frame>

<style>
	h2 {
		margin: 0 0 0.5rem;
		overflow-wrap: anywhere;
	}
	h2.next {
		margin-top: 1.5rem !important;
	}
	h3 {
		margin: 1rem 0 0.4rem;
		font-size: 1rem;
	}
	.block p {
		margin: 0 0 0.35rem;
		font-size: 0.92rem;
		overflow-wrap: anywhere;
	}
	.good {
		color: var(--ok);
		font-weight: 600;
	}
</style>
