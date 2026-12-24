<script lang="ts">
	import {
		FAULT_NAMES,
		gearName,
		plateName,
		roundsKept,
		roundsText,
		wearNow,
		type SeenMine
	} from '@sw-char/engine';

	/** Loose rounds, and what is broken or worn. */
	let { m }: { m: SeenMine } = $props();
	const s = $derived(m.state);
	const p = $derived(m.profile);
</script>

{#each roundsKept(s, p) as r (r.kind)}<p>{roundsText(r)}</p>{/each}
{#each Object.entries(s.faults) as [k, x] (k)}
	<p class="warn">{gearName(k)}: {FAULT_NAMES[x]}</p>
{/each}
{#each s.plates as k (k)}<p class="warn">{plateName(k)} ruined</p>{/each}
{#if p.gear.wear.some((w) => wearNow(s, w))}
	<p class="muted">
		Wear: {p.gear.wear
			.filter((w) => wearNow(s, w))
			.map((w) => `${w.name} ${wearNow(s, w)}`)
			.join(', ')}
	</p>
{/if}

<style>
	p {
		margin: 0.5rem 0 0;
	}
	.warn {
		color: var(--accent);
		font-weight: 600;
	}
</style>
