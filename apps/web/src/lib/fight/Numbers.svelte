<script lang="ts">
	import type { SeenMine } from '@sw-char/engine';

	/** The numbers of a player character in a fight. */
	let { m }: { m: SeenMine } = $props();
	const s = $derived(m.state);
	const p = $derived(m.profile);
</script>

<dl>
	<div>
		<dt>Wounds</dt>
		<dd>{s.wounds} / {p.maxWounds}</dd>
	</div>
	<div>
		<dt>Fatigue</dt>
		<dd>{s.fatigue}</dd>
	</div>
	<div>
		<dt>Bennies</dt>
		<dd>{s.bennies}</dd>
	</div>
	{#if s.conviction}<div>
			<dt>Conviction</dt>
			<dd>{s.conviction}</dd>
		</div>{/if}
	{#if p.powerPoints}
		<div>
			<dt>Power Points</dt>
			<dd>{s.powerPoints} / {p.powerPoints}</dd>
		</div>
	{/if}
	<div>
		<dt>Pace</dt>
		<dd>{p.pace}</dd>
	</div>
	<div>
		<dt>Parry</dt>
		<dd>{p.parry}</dd>
	</div>
	<div>
		<dt>Toughness</dt>
		<dd>{p.toughness}</dd>
	</div>
</dl>

<style>
	dl {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(5rem, 1fr));
		gap: 0.5rem 0.75rem;
		margin: 0.75rem 0 0;
	}
	dt {
		font-size: 0.85rem;
		color: var(--muted);
	}
	dd {
		margin: 0;
		font-size: 1.15rem;
		font-weight: 700;
	}
</style>
