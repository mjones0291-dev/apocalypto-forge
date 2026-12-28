<script lang="ts">
	import type { CompareRow } from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import { STATUS_NAMES } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const c = $derived(data.comparison);
</script>

<svelte:head><title>Compare vehicles · Character Forge</title></svelte:head>

{#snippet pick(name: 'a' | 'b', label: string)}
	<div>
		<label for={name}>{label}</label>
		<select id={name} {name} value={data[name]} required>
			<option value="">Choose…</option>
			{#each data.vehicles as v (v.id)}
				<option value={v.id}>{v.name} ({v.ownerName})</option>
			{/each}
		</select>
	</div>
{/snippet}

{#snippet table(first: string, list: CompareRow[])}
	<div class="scroll">
		<table>
			<thead>
				<tr>
					<th scope="col">{first}</th>
					{#each c?.sides ?? [] as s (s.id)}<th scope="col">{s.name}</th>{/each}
				</tr>
			</thead>
			<tbody>
				{#each list as r (r.label)}
					<tr class={{ differs: r.differs }}>
						<th scope="row">
							{r.label}{#if r.differs}<span class="sr">, differs</span>{/if}
						</th>
						<td>{r.a}</td>
						<td>{r.b}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/snippet}

<p class="back"><a href={resolve('/vehicles')}>Vehicles</a></p>
<h1>Compare vehicles</h1>

{#if data.vehicles.length < 2}
	<p class="muted">There must be two vehicles you can see before you can compare them.</p>
{:else}
	<form method="GET" class="card pick">
		{@render pick('a', 'First')}
		{@render pick('b', 'Second')}
		<button type="submit">Compare</button>
	</form>
	{#if data.a && data.a === data.b}
		<p class="muted">Choose two different vehicles.</p>
	{/if}
{/if}

{#if c}
	<p>
		{#each c.sides as s, i (s.id)}{i ? ' and ' : ''}<a
				href={resolve('/vehicles/[id]', { id: s.id })}
			>
				{s.name}
			</a>
			({s.ownerName}, {STATUS_NAMES[s.status].toLowerCase()}){/each}. What differs comes first, in
		bold.
	</p>
	<section class="card">
		<h2>Figures</h2>
		{@render table('Figure', c.figures)}
	</section>
	<section class="card">
		<h2>Mod slots</h2>
		{@render table('Slots for', c.slots)}
	</section>
{/if}

<style>
	h2 {
		margin-top: 0;
	}
	.pick {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		align-items: flex-end;
		margin-bottom: 1rem;
	}
	.pick div {
		flex: 1 1 14rem;
	}
	.pick label,
	.pick button {
		margin-top: 0;
	}
	section {
		margin-bottom: 1rem;
	}
	.scroll {
		overflow-x: auto;
	}
	table {
		table-layout: fixed;
	}
	th,
	td {
		overflow-wrap: anywhere;
	}
	tbody th {
		font-weight: 400;
	}
	.differs th,
	.differs td {
		font-weight: 700;
	}
	.sr {
		position: absolute;
		clip-path: inset(50%);
		width: 1px;
		height: 1px;
		overflow: hidden;
	}
	@media print {
		.back,
		.pick {
			display: none;
		}
		tr {
			break-inside: avoid;
		}
	}
</style>
