<script lang="ts">
	import { signedNumber, startOfTurn, traitPenalty, type SeenMine } from '@sw-char/engine';

	/** What a player character suffers from. */
	let { m }: { m: SeenMine } = $props();
	const s = $derived(m.state);
	const p = $derived(m.profile);
</script>

{#each startOfTurn(s) as x (x)}<p class="warn">{x}</p>{/each}
{#if traitPenalty(s, p)}
	<p class="warn">
		Trait rolls {signedNumber(traitPenalty(s, p))} for Wounds, Fatigue and distraction.
	</p>
{/if}
{#if s.injuries.length}
	<p><strong>Injuries:</strong> {s.injuries.map((x) => x.name).join('; ')}</p>
{/if}
{#if s.conditions.length}
	<p>
		<strong>Also:</strong>
		{s.conditions
			.map((x) => (x.turns ? `${x.name} (${x.turns} ${x.turns === 1 ? 'turn' : 'turns'})` : x.name))
			.join('; ')}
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
