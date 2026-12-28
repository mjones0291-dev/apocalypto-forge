<script lang="ts">
	/** The areas where its maker is ahead of ordinary technology: set by the GM, asked for by a player. */
	import type { VehicleSession } from './session.svelte.ts';
	import { AREA_NAMES, AREAS } from './words.ts';

	let { s }: { s: VehicleSession } = $props();
	const asked = $derived(s.doc.advancedAsked);
</script>

<fieldset>
	<legend>Advanced areas</legend>
	<p class="muted">
		In an advanced area the Mods take half the slots, but only the maker has the parts.
		{s.gm
			? 'Setting them here answers any request.'
			: 'The GM decides: until then the full slots count, and the design cannot be submitted.'}
	</p>
	{#each AREAS as a (a)}
		<label class="check">
			<input
				type="checkbox"
				checked={s.areas.includes(a)}
				onchange={(e) => s.setArea(a, e.currentTarget.checked)}
			/>
			{AREA_NAMES[a]}
			{#if asked && asked.includes(a) !== s.doc.advanced.includes(a)}
				<span class="tag gm">{asked.includes(a) ? 'asked for' : 'asked to drop'}</span>
			{/if}
		</label>
	{/each}
</fieldset>

<style>
	fieldset {
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		margin: 1rem 0 0;
	}
	legend {
		font-weight: 600;
		font-size: 0.9rem;
	}
	p {
		margin: 0;
		font-size: 0.9rem;
	}
</style>
