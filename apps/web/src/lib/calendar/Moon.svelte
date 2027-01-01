<script lang="ts">
	/** One of the moon's four phases, as it looks from the northern half of the world. */
	import { PHASE_NAMES, type Phase } from '@sw-char/engine';

	let { phase, size = 16 }: { phase: Phase; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 16 16" role="img" aria-label={PHASE_NAMES[phase]}>
	<title>{PHASE_NAMES[phase]}</title>
	<circle cx="8" cy="8" r="7" class={phase === 'full' ? 'lit' : 'dark'} />
	{#if phase === 'first'}<path d="M8 1a7 7 0 0 1 0 14z" class="lit" />
	{:else if phase === 'last'}<path d="M8 1a7 7 0 0 0 0 14z" class="lit" />{/if}
	<circle cx="8" cy="8" r="7" class="edge" />
</svg>

<style>
	svg {
		vertical-align: -0.15em;
		flex: none;
	}
	.lit {
		fill: #fffdf5;
	}
	.dark {
		fill: var(--ink);
	}
	.edge {
		fill: none;
		stroke: var(--ink);
	}
</style>
