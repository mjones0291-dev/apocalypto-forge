<script lang="ts">
	import { creationBudget } from '@sw-char/engine';
	import { choiceName, cite } from '#lib/format.ts';
	import type { Builder } from './builder.svelte.ts';
	import EdgeFields from './EdgeFields.svelte';
	import EdgePicker from './EdgePicker.svelte';

	let { b }: { b: Builder } = $props();

	const c = $derived(b.build.creation);
	const budget = $derived(creationBudget(c, b.rules));
	const allowed = $derived(budget.edges);
</script>

<h2>Edges at creation</h2>
<p>
	<strong class={{ over: c.edges.length > allowed }}>
		{c.edges.length} of {allowed} Edges taken.
	</strong>
	Every human has one free; Hindrance points buy more at 2 each.
	{#if budget.because.edges.length}{budget.because.edges.join(' and ')} gives another free.{/if}
	An Arcane Background is an Edge, and brings its powers. Take one if you want magic: there is only ever
	one.
</p>

{#each c.edges as e, i (i)}
	{const item = $derived(b.rules.get('edge', e.id))}
	{const step = $derived(b.optionsFor(0, i))}
	<div class="taken">
		<div class="head">
			<strong>
				{b.rules.name('edge', e.id)}{e.choice ? ` (${choiceName(e.id, e.choice, b.rules)})` : ''}
			</strong>
			{#if item}<span class="muted">{cite(item.source)}</span>{/if}
			{#if !b.creationLocked}
				<button class="link" type="button" onclick={() => b.build.creation.edges.splice(i, 1)}>
					Remove
				</button>
			{/if}
		</div>
		<p class="muted">{item?.summary}</p>
		{#if step}
			<EdgeFields
				entry={e}
				{step}
				rules={b.rules}
				locked={b.creationLocked}
				readonly={b.buildLocked}
				loose={b.loose}
				settledPowers={b.creationLocked ? b.settledPowers(0, i) : []}
				onchange={(next) => (b.build.creation.edges[i] = next)}
			/>
		{/if}
	</div>
{/each}

{#if !b.creationLocked && b.steps[0]}
	{#if c.edges.length < allowed || b.loose}
		<h3>Add an Edge</h3>
		<EdgePicker
			step={b.steps[0]}
			rules={b.rules}
			onpick={(id) => b.build.creation.edges.push({ id })}
		/>
	{:else}
		<p class="muted">Remove one to choose another. Advances bring more.</p>
	{/if}
{/if}

<style>
	.over {
		color: var(--accent);
	}
</style>
