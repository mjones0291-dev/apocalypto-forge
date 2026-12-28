<script lang="ts">
	import type { VehicleWorksheet } from '@sw-char/engine';

	let { w }: { w: VehicleWorksheet } = $props();
</script>

<div class="both">
	{#if w.weights.length}
		<table>
			<thead><tr><th>Item</th><th class="n">Weight</th></tr></thead>
			<tbody>
				{#each w.weights as l, i (i)}
					<tr><td>{l.item}</td><td class="n">{l.lb}</td></tr>
				{/each}
				<tr class="total"><td>Total</td><td class="n">{w.total}</td></tr>
				{#if w.limit}
					<tr class={{ error: w.limit.over }}>
						<td>{w.limit.over ? 'Over the limit by' : 'Left under the limit'}</td>
						<td class="n">{w.limit.left}</td>
					</tr>
					<tr>
						<td>Limit for Size {w.limit.size}</td>
						<td class="n">{w.limit.lb}</td>
					</tr>
				{/if}
			</tbody>
		</table>
	{/if}
	{#if w.ranges.length || w.basis.length}
		<div>
			{#if w.ranges.length}
				<table>
					<thead><tr><th>Figure</th><th>Lasts</th><th class="n">Distance</th></tr></thead>
					<tbody>
						{#each w.ranges as r (r.label)}
							<tr><td>{r.label}</td><td>{r.time}</td><td class="n">{r.miles}</td></tr>
						{/each}
					</tbody>
				</table>
			{/if}
			<p>{w.basis.join(' ')}</p>
		</div>
	{/if}
</div>

<style>
	.both {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
		gap: 0.75rem 1.5rem;
		align-items: start;
	}
	table {
		font-size: 0.92rem;
	}
	.n {
		text-align: right;
		white-space: nowrap;
	}
	.total {
		font-weight: 700;
	}
	p {
		margin: 0.4rem 0 0;
		font-size: 0.9em;
	}
</style>
