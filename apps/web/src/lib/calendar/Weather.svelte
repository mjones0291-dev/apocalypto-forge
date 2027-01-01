<script lang="ts">
	/** One day's weather. Players' weather has only what they may know. */
	import type { DayWeather, SeenWeather } from '#lib/server/weather.ts';

	let { weather }: { weather: SeenWeather | DayWeather } = $props();
	const ice = $derived('ice' in weather ? weather.ice : undefined);
</script>

<p class="what">
	<strong>{weather.name}. {weather.band},</strong>
	{weather.range}
	{#if 'held' in weather}
		{#if weather.card}<span class="tag">{weather.card}</span>{/if}
		{#if weather.run}<span class="tag">Day {weather.run.day} of {weather.run.of}</span>{/if}
		{#if weather.seen}<span class="tag open">Players see it</span>
		{:else}<span class="tag gm">{weather.held ? 'Kept from players' : 'Only you see it'}</span>{/if}
	{/if}
</p>
<ul>
	{#each weather.lines as line (line)}<li>{line}</li>{/each}
	{#if 'gmNote' in weather && weather.gmNote}
		<li>{weather.gmNote} <span class="tag gm">Only you see it</span></li>
	{/if}
	{#if ice}
		<li>
			{#if ice.days}
				River ice: {ice.open ? 'at least ' : ''}{ice.days}
				{ice.days === 1 ? 'day' : 'days'} in a row of hard cold or worse, this one counted.
				{#if ice.holds.length}It holds {ice.holds.join(', ')}.{:else}It holds nobody{ice.open
						? ', as far as is known'
						: ''}.{/if}
			{:else}
				River ice: none that holds, by the rule.
			{/if}
			{#if ice.next}{ice.next.days} in a row hold {ice.next.what}.{/if}
		</li>
	{/if}
</ul>

<style>
	.what {
		margin: 0 0 0.35rem;
	}
	.tag {
		margin-left: 0.25rem;
	}
	ul {
		margin: 0;
		padding-left: 1.25rem;
	}
</style>
