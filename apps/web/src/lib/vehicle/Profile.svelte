<script lang="ts">
	import type { VehicleProfile } from '@sw-char/engine';
	import SlotTable from './SlotTable.svelte';

	let { p }: { p: VehicleProfile } = $props();
</script>

<dl>
	{#each p.row as c (c.label)}
		<div>
			<dt>{c.label}</dt>
			<dd>{c.value}</dd>
		</div>
	{/each}
</dl>
<p><strong>Notes:</strong> {p.notes.join(', ')}.</p>
{#if p.weapons.length}
	<div class="scroll">
		<table>
			<thead>
				<tr>
					<th>Weapon</th><th>Range</th><th>Damage</th><th>AP</th><th>RoF</th><th>Ammunition</th><th>
						Notes
					</th>
				</tr>
			</thead>
			<tbody>
				{#each p.weapons as w, i (i)}
					<tr>
						<td>{w.name}</td>
						<td>{w.range}</td>
						<td>{w.damage}</td>
						<td>{w.ap}</td>
						<td>{w.rof}</td>
						<td>{w.ammunition}</td>
						<td>{[...w.notes, ...(w.load ? ['When loaded'] : [])].join('. ')}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
<p><strong>Attacks against it:</strong> {p.attacks}</p>
{#if p.loads.length}<p><strong>Loaded with:</strong> {p.loads.join(', ')}.</p>{/if}
{#if p.advanced.length}
	<p>
		<strong>Advanced:</strong>
		{p.advanced.join(', ')}. Parts come only from {p.maker ?? 'its maker'}, and Repair rolls on them
		are at -2. Mr. Fix It cancels the penalty.
	</p>
{/if}
<h3>Mod slots</h3>
<SlotTable {...p.slots} />

<style>
	dl {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.5rem;
		margin: 0 0 0.75rem;
	}
	dt {
		font-size: 0.8rem;
		color: var(--muted);
	}
	dd {
		margin: 0;
		font-weight: 600;
	}
	.scroll {
		overflow-x: auto;
	}
	table {
		font-size: 0.92rem;
	}
	th:last-child {
		min-width: 11rem;
	}
</style>
