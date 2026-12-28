<script lang="ts">
	import type { SlotLine } from '@sw-char/engine';

	let {
		lines,
		full,
		used,
		total
	}: {
		lines: SlotLine[];
		full: number;
		used: number;
		total: number;
	} = $props();
</script>

<div class="scroll">
	<table>
		<thead>
			<tr><th>Mod</th><th>Number</th><th>Each</th><th>Full</th><th>Cost here</th></tr>
		</thead>
		<tbody>
			{#each lines as l, i (i)}
				<tr>
					<td>
						{l.name}{#if l.area}&nbsp;<span class="tag open">advanced</span>{/if}
					</td>
					<td>{l.count}</td>
					<td>{l.each ?? ''}</td>
					<td>{l.full}</td>
					<td>{l.cost}</td>
				</tr>
			{/each}
			<tr class="total">
				<td>Total</td><td></td><td></td><td>{full}</td>
				<td class={{ error: used > total }}>{used} of {total}</td>
			</tr>
		</tbody>
	</table>
</div>

<style>
	.scroll {
		overflow-x: auto;
	}
	table {
		font-size: 0.92rem;
	}
	.total {
		font-weight: 700;
	}
	/* On a phone the cost must show without scrolling; what each one takes can go. */
	@media (max-width: 500px) {
		th,
		td {
			padding: 0.4rem 0.25rem;
		}
		th:nth-child(3),
		td:nth-child(3) {
			display: none;
		}
	}
</style>
