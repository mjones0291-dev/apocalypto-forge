<script lang="ts">
	import type { Snippet } from 'svelte';

	/** The box a player fills in to do something in their turn. */
	let { label, children }: { label: string; children: Snippet } = $props();
</script>

<div class="panel" role="group" aria-label={label}>{@render children()}</div>

<style>
	.panel {
		margin-top: 0.5rem;
		padding: 0.6rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
	}
	.panel > :global(* + *) {
		margin-top: 0.5rem;
	}
	.panel :global {
		label {
			display: flex;
			flex-wrap: wrap;
			gap: 0.25rem 0.6rem;
			align-items: center;
			margin-bottom: 0;
		}
		select {
			width: auto;
			max-width: 100%;
			font-weight: 400;
		}
		.wide select,
		.wide input {
			flex: 1 1 12rem;
			min-width: 0;
		}
		.aim,
		.ticks {
			display: flex;
			flex-wrap: wrap;
			gap: 0.4rem 0.75rem;
			align-items: center;
		}
		.aim select {
			flex: 1 1 8rem;
			min-width: 0;
		}
		.tick {
			display: inline-flex;
			flex-wrap: nowrap;
			font-weight: 400;
			min-height: 2rem;
		}
		.tick input {
			width: auto;
		}
		.num {
			width: 4.5rem;
		}
		button {
			min-height: 2.5rem;
		}
		summary {
			cursor: pointer;
		}
		p {
			margin-bottom: 0;
		}
		.warn {
			color: var(--accent);
			font-weight: 600;
		}
	}
</style>
