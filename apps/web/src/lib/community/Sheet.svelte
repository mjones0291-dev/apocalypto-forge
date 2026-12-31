<script lang="ts">
	/** A community's sheet, for players and the GM alike. `acts` adds the GM's buttons to a line. */
	import type { Snippet } from 'svelte';
	import type { SeenCommunity } from '#lib/server/communities.ts';

	interface Props {
		sheet: SeenCommunity;
		acts?: Snippet<['shortage' | 'lasting' | 'work' | 'pledge', number]>;
	}
	let { sheet, acts }: Props = $props();
	const full = $derived(sheet.limit ? Math.min(100, (sheet.food / sheet.limit) * 100) : 0);
	const weeks = $derived(Math.floor(sheet.food / 5));
	const trade = $derived([
		sheet.trade.road ? 'the road to market is open' : 'the road to market is closed',
		...sheet.trade.agreements.map((a) => `an agreement with ${a}`)
	]);
	const months = $derived([...sheet.months].reverse());
</script>

{#snippet line(
	kind: 'shortage' | 'lasting' | 'work' | 'pledge',
	id: number,
	text: string,
	more = ''
)}
	<li>
		<span>
			{text}{#if more}<span class="muted">. {more}</span>{/if}
		</span>
		{#if acts}<span class="acts">{@render acts(kind, id)}</span>{/if}
	</li>
{/snippet}

<section class="card">
	<dl class="figures">
		<div class="food">
			<dt>Food-days</dt>
			<dd>{sheet.food} <small>of {sheet.limit} at most</small></dd>
			<div class="bar" class:low={sheet.food < 30} aria-hidden="true">
				<span style:width="{full}%"></span>
			</div>
			<p class="muted small">
				{#if sheet.food === 0}
					The stores are empty{sheet.weeksOut
						? `, for ${sheet.weeksOut} ${sheet.weeksOut === 1 ? 'week' : 'weeks'} now`
						: ''}.
				{:else}
					{weeks} {weeks === 1 ? 'week' : 'weeks'} of winter at 5 a week.
				{/if}
			</p>
		</div>
		<div>
			<dt>Population</dt>
			<dd>{sheet.population}</dd>
		</div>
		{#each sheet.dice as d (d.id)}
			<div>
				<dt>{d.name}</dt>
				<dd>
					d{d.now}{#if d.usually}<small> strained, usually d{d.usually}</small>{/if}
				</dd>
			</div>
		{/each}
	</dl>
	<p>
		<strong>Trade:</strong>
		{trade.join('; ')}.
		{#if sheet.trade.out.length}
			<strong>Out of action:</strong> {sheet.trade.out.join(', ')}.
		{/if}
		{#if sheet.scrap}<span class="muted">Scrap silver: {sheet.scrap} lb.</span>{/if}
	</p>
</section>

{#if sheet.shortages.length || sheet.lasting.length}
	<section class="card">
		{#if sheet.shortages.length}
			<h2>Short, or broken</h2>
			<ul>
				{#each sheet.shortages as s (s.id)}{@render line('shortage', s.id, s.text, s.effect)}{/each}
			</ul>
		{/if}
		{#if sheet.lasting.length}
			<h2>Going on</h2>
			<ul>
				{#each sheet.lasting as l (l.id)}
					{@render line('lasting', l.id, l.detail ? `${l.label}: ${l.detail}` : l.label)}
				{/each}
			</ul>
		{/if}
	</section>
{/if}

{#if sheet.works.length || sheet.pledges.length}
	<section class="card">
		{#if sheet.works.length}
			<h2>Large works</h2>
			<ul>
				{#each sheet.works as w (w.id)}
					{@render line(
						'work',
						w.id,
						w.name,
						[
							w.weeks === undefined
								? ''
								: w.weeks
									? `${w.weeks} ${w.weeks === 1 ? 'week' : 'weeks'} left`
									: 'the work is done',
							w.feeds ? 'its laborers eat 2d6 food-days a month' : ''
						]
							.filter(Boolean)
							.join('; ')
					)}
				{/each}
			</ul>
		{/if}
		{#each [{ by: 'community', title: 'Promised by the community' }, { by: 'others', title: 'Promised to the community' }] as side (side.by)}
			{@const list = sheet.pledges.filter((p) => p.by === side.by)}
			{#if list.length}
				<h2>{side.title}</h2>
				<ul>
					{#each list as p (p.id)}{@render line('pledge', p.id, p.text)}{/each}
				</ul>
			{/if}
		{/each}
	</section>
{/if}

{#if months.length}
	<section class="card">
		<h2>Month by month</h2>
		<div class="scroll">
			<table>
				<thead>
					<tr>
						<th scope="col">Month</th>
						<th scope="col">Trade roll</th>
						<th scope="col">Newcomers</th>
						<th scope="col">Event card</th>
						<th scope="col">Food-days</th>
					</tr>
				</thead>
				<tbody>
					{#each months as m, i (months.length - i)}
						<tr>
							<th scope="row">{m.label}</th>
							<td>{m.trade ?? ''}</td>
							<td>{m.growth ?? ''}</td>
							<td>{m.card ?? ''}</td>
							<td>{m.food}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		font-size: 1.1rem;
		margin: 1rem 0 0.25rem;
	}
	h2:first-child {
		margin-top: 0;
	}
	.figures {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem 2rem;
		margin: 0;
	}
	.food {
		flex: 1 1 14rem;
	}
	dt {
		font-size: 0.85rem;
		color: var(--muted);
	}
	dd {
		margin: 0;
		font-size: 1.5rem;
		font-weight: 700;
	}
	dd small {
		margin-left: 0.3rem;
		font-size: 0.85rem;
		font-weight: 400;
		color: var(--muted);
	}
	.bar {
		height: 0.5rem;
		border-radius: 999px;
		background: var(--rule);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--ok);
	}
	.bar.low span {
		background: var(--accent);
	}
	.small {
		font-size: 0.9rem;
		margin: 0.25rem 0 0;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.25rem 1rem;
		border-top: 1px solid var(--rule);
		padding: 0.4rem 0;
		overflow-wrap: anywhere;
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.75rem;
	}
	.scroll {
		overflow-x: auto;
	}
</style>
