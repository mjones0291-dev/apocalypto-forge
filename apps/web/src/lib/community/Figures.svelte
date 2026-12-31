<script lang="ts">
	/** The figures of a sheet as the GM sets them, at the start or by hand later. */
	import {
		MAINSTAY_NAMES,
		MAINSTAYS,
		MEASURE_NAMES,
		MEASURES,
		type Figures
	} from '@sw-char/engine';

	let { figures }: { figures: Figures } = $props();
	const uid = $props.id();
</script>

{#snippet num(name: string, label: string, value: number, step = '1')}
	<div>
		<label for="{uid}-{name}">{label}</label>
		<input id="{uid}-{name}" {name} type="number" min="0" {step} required {value} />
	</div>
{/snippet}

<div class="grid">
	{@render num('population', 'Population', figures.population)}
	{@render num('food', 'Food-days', figures.food, '0.1')}
	{@render num('limit', 'Most the stores hold', figures.limit)}
	{#each MEASURES as m (m)}
		<div>
			<label for="{uid}-{m}">{MEASURE_NAMES[m]}</label>
			<select id="{uid}-{m}" name={m} value={String(figures[m])}>
				{#each [4, 6, 8, 10, 12] as d (d)}<option value={String(d)}>d{d}</option>{/each}
			</select>
		</div>
	{/each}
	{@render num('fields', 'Herds, greenhouses and fields', figures.fields)}
	{@render num('scrap', 'Scrap silver, in pounds', figures.scrap)}
</div>
<label for="{uid}-agreements">Trade agreements, one to a line</label>
<textarea id="{uid}-agreements" name="agreements" rows="2" value={figures.agreements.join('\n')}
></textarea>
<div class="ticks">
	<label>
		<input type="checkbox" name="road" checked={figures.road} /> The road to market is open
	</label>
	{#each MAINSTAYS as m (m)}
		<label>
			<input type="checkbox" name="out:{m}" checked={figures.out[m]} />
			{MAINSTAY_NAMES[m]} out of action
		</label>
	{/each}
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
		gap: 0 0.75rem;
		align-items: end;
	}
	.ticks {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1.25rem;
		margin-top: 0.75rem;
	}
	.ticks label {
		margin: 0;
		font-weight: 400;
	}
</style>
