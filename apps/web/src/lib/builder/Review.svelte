<script lang="ts">
	import { statBlock } from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import Rich from '#lib/Rich.svelte';
	import type { Builder } from './builder.svelte.ts';
	import GmPanel from './GmPanel.svelte';
	import Issues from './Issues.svelte';

	let { b }: { b: Builder } = $props();

	const block = $derived(statBlock(b.snap, b.ev, b.rules));
	const errors = $derived(b.ev.issues.filter((i) => i.severity === 'error').length);
</script>

<h2>Review</h2>
<div class="sheet">
	{#each block.lines as line (line.key)}<p><Rich text={line.text} /></p>{/each}
</div>

<h3>Rules check</h3>
{#if b.ev.issues.length}
	<Issues issues={b.ev.issues} ongo={(i) => b.goTo(i)} />
{:else}
	<p>Everything checks.</p>
{/if}
<p>
	{#if b.loose}
		An NPC may keep a rule break. Save, and it is on your roster.
	{:else if errors}
		You can save this as it is and come back to it. Fix the problems before submitting it.
	{:else if b.status === 'draft'}
		Save, then submit it to the GM from <a href={resolve('/characters/[id]', { id: b.id })}>
			the character's page
		</a>.
	{/if}
</p>

{#if b.gm}<GmPanel {b} />{/if}

<style>
	.sheet {
		background: #fff;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		padding: 0.8rem 1rem;
	}
	.sheet p {
		margin: 0 0 0.4rem;
	}
</style>
