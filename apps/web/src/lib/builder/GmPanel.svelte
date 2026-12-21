<script lang="ts">
	/** What only the GM sets. The server ignores these fields in a player's save. */
	import Abilities from './Abilities.svelte';
	import type { Builder } from './builder.svelte.ts';
	import Implants from './Implants.svelte';
	import Overrides from './Overrides.svelte';

	let { b }: { b: Builder } = $props();

	const number = (text: string) =>
		text === '' ? undefined : Math.max(0, Math.trunc(Number(text)));
</script>

<h3>GM settings</h3>
<div class="fields">
	<div>
		<label for="target">Advances in all</label>
		<input
			id="target"
			type="number"
			min="0"
			max="100"
			value={b.doc.targetAdvances ?? ''}
			onchange={(e) => (b.doc.targetAdvances = number(e.currentTarget.value))}
		/>
	</div>
	<div>
		<label for="set">Advances settled (blank: creation is open too)</label>
		<input
			id="set"
			type="number"
			min="0"
			max="100"
			value={b.doc.setAdvances ?? ''}
			onchange={(e) => (b.doc.setAdvances = number(e.currentTarget.value))}
		/>
	</div>
</div>
<label class="check">
	<input type="checkbox" bind:checked={b.doc.options.veteranSpecializations} />
	Veteran's free specializations (Section 16: 3 for Shooting, 2 for others)
</label>

<h4>Augmentations</h4>
<Implants {b} />

{#if b.loose}
	<h4>Special Abilities</h4>
	<Abilities {b} />
	<h4>Numbers kept against the rules</h4>
	<Overrides {b} />
{/if}

{#if b.doc.approvals.length}
	<h4>What you have allowed</h4>
	<ul>
		{#each b.doc.approvals as a, i (a.ref)}
			<li>
				{b.rules.name(a.ref.split(':')[0] as 'edge', a.ref.split(':')[1] ?? '')}: {a.reason}
				<button class="link" type="button" onclick={() => b.doc.approvals.splice(i, 1)}>
					Withdraw
				</button>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.fields {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem;
	}
	.check {
		font-weight: 400;
	}
	h4 {
		margin: 1rem 0 0.25rem;
	}
	ul {
		padding-left: 1.2rem;
	}
</style>
