<script lang="ts">
	/** How many Advances an NPC has: one at a time, or straight to a Rank. */
	import { rankForAdvances, RANK_NAMES } from '@sw-char/engine';

	let {
		advances,
		min = 0,
		onset
	}: { advances: number; min?: number; onset: (n: number) => void } = $props();

	const RANKS = [0, 4, 8, 12, 16].map((n) => ({ n, name: RANK_NAMES[rankForAdvances(n)] }));
	const rank = $derived(rankForAdvances(advances));
</script>

<div class="level" role="group" aria-label="Level by Advances">
	<span class="count">
		<button
			class="step"
			type="button"
			aria-label="One Advance fewer"
			disabled={advances <= min}
			onclick={() => onset(advances - 1)}
		>
			−
		</button>
		<strong>{advances} {advances === 1 ? 'Advance' : 'Advances'}</strong>
		<button
			class="step"
			type="button"
			aria-label="One Advance more"
			disabled={advances >= 100}
			onclick={() => onset(advances + 1)}
		>
			+
		</button>
	</span>
	{#each RANKS as r (r.n)}
		<button
			type="button"
			class={rankForAdvances(r.n) === rank ? '' : 'secondary'}
			aria-pressed={rankForAdvances(r.n) === rank}
			disabled={r.n < min && rankForAdvances(r.n) !== rank}
			title="{r.n} Advances"
			onclick={() => onset(Math.max(min, r.n))}
		>
			{r.name}
		</button>
	{/each}
</div>

<style>
	.level {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
		margin: 0.5rem 0;
	}
	.level button:not(:global(.step)) {
		margin: 0;
		padding: 0.25rem 0.6rem;
		font-size: 0.9rem;
	}
	.count {
		margin-right: 0.5rem;
		white-space: nowrap;
	}
</style>
