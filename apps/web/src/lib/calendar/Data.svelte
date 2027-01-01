<script lang="ts">
	/** Astronomical data for one day. */
	import { timeText, type AstronomicalDay, type Span } from '@sw-char/engine';
	import Moon from './Moon.svelte';

	let { day, place }: { day: AstronomicalDay; place: string } = $props();

	const at = (time: string | undefined, none: string) => (time ? timeText(time) : none);
	const length = $derived(
		`${Math.floor(day.dayLength / 60)} h ${String(day.dayLength % 60).padStart(2, '0')} min`
	);
	const rows = $derived([
		['Sunrise', at(day.sun.from, day.sun.all === 'up' ? 'Up all day' : 'None')],
		['Sunset', at(day.sun.to, day.sun.all === 'up' ? 'Up all day' : 'None')],
		['Daylight', length],
		['Moonrise', at(day.moonrise, 'None this day')],
		['Moonset', at(day.moonset, 'None this day')]
	]);
	function twilight(name: string, { from, to, all }: Span, hint: string): string {
		if (all)
			return all === 'up' ? `${name} lasts all night.` : `No ${name.toLowerCase()} this day.`;
		const hours = [from && `from ${timeText(from)}`, to && `until ${timeText(to)}`];
		return `${name} ${hours.filter(Boolean).join(' and ')}: ${hint}.`;
	}
</script>

<dl>
	{#each rows as [name, value] (name)}
		<div>
			<dt>{name}</dt>
			<dd>{value}</dd>
		</div>
	{/each}
	<div>
		<dt>Moon</dt>
		<dd>
			{#if day.exact}<span aria-hidden="true"><Moon phase={day.exact.phase} /></span>{/if}
			{day.phase}{day.exact ? ` at ${timeText(day.exact.time)}` : ''}, {day.lit}% lit
		</dd>
	</div>
	{#if day.season}
		<div>
			<dt>{day.season.name}</dt>
			<dd>{timeText(day.season.time)}</dd>
		</div>
	{/if}
</dl>
<p class="muted small">
	{twilight('Civil twilight', day.civil, 'dim, and outside these hours dark')}
	{twilight('Nautical twilight', day.nautical, 'some light on the horizon')}
	Worked out for {place}.
</p>

<style>
	dl {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.75rem;
		margin: 0;
	}
	dt {
		font-size: 0.85rem;
		color: var(--muted);
	}
	dd {
		margin: 0;
		font-weight: 600;
	}
	.small {
		font-size: 0.9rem;
		margin: 0.6rem 0 0;
	}
</style>
