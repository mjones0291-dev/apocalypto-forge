<script lang="ts">
	/** How many Advances a character has: one at a time, or straight to a Rank. */
	import { rankForAdvances } from '@sw-char/engine';
	import { CAMPAIGN_LEVEL, LEVELS } from '#lib/format.ts';

	let {
		advances,
		min = 0,
		campaign = false,
		onset
	}: {
		advances: number;
		min?: number;
		/** Offer the level this campaign's player characters start at. */
		campaign?: boolean;
		onset: (n: number) => void;
	} = $props();

	const rank = $derived(rankForAdvances(advances));
	const atCampaign = $derived(campaign && advances === CAMPAIGN_LEVEL);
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
	{#each LEVELS as l (l.advances)}
		{const on = $derived(rankForAdvances(l.advances) === rank && !atCampaign)}
		<button
			type="button"
			class={on ? '' : 'secondary'}
			aria-pressed={on}
			disabled={l.advances < min && rankForAdvances(l.advances) !== rank}
			title="{l.advances} Advances"
			onclick={() => onset(Math.max(min, l.advances))}
		>
			{l.name}
		</button>
	{/each}
	{#if campaign}
		<button
			type="button"
			class={atCampaign ? '' : 'secondary'}
			aria-pressed={atCampaign}
			disabled={CAMPAIGN_LEVEL < min}
			title="What Section 5 gives this campaign's player characters"
			onclick={() => onset(CAMPAIGN_LEVEL)}
		>
			Legendary, {CAMPAIGN_LEVEL} Advances
		</button>
	{/if}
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
