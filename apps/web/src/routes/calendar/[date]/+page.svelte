<script lang="ts">
	import { dateText, dayText, monthOf, monthText } from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import Data from '#lib/calendar/Data.svelte';
	import Entries from '#lib/calendar/Entries.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const as = $derived(data.preview ? '?as=player' : '');
	const month = $derived(monthOf(data.date));
</script>

<svelte:head><title>{dayText(data.date)} · Character Forge</title></svelte:head>

<p>
	<a href="{resolve('/calendar')}?month={month}{data.preview ? '&as=player' : ''}">
		{monthText(month)}
	</a>
</p>
{#if data.preview}
	<p class="card notice">
		This is what players see. <a href={resolve('/calendar/[date]', { date: data.date })}>
			Back to your own view
		</a>
	</p>
{/if}
<h1>
	{dateText(data.date)}
	{#if data.today}<span class="tag open">Today</span>{/if}
</h1>
<p class="near">
	{#if data.before}<a href="{resolve('/calendar/[date]', { date: data.before })}{as}">
			The day before
		</a>{/if}
	{#if data.after}<a href="{resolve('/calendar/[date]', { date: data.after })}{as}">
			The day after
		</a>{/if}
</p>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

{#if data.day}
	<section class="card">
		<h2>Astronomical data</h2>
		<Data day={data.day} place={data.place} />
		{#if data.months?.length}
			<p>
				A new month begins for
				{#each data.months as m, i (m.id)}{i ? ', ' : ''}<a
						href={resolve('/world/[id]/community', { id: m.id })}
					>
						{m.name}
					</a>{/each}.
			</p>
		{/if}
	</section>
{:else}
	<p class="card">
		<a href={resolve('/calendar')}>Set the date</a> to have the astronomical data for each day.
	</p>
{/if}

<section class="card">
	<h2>Log</h2>
	{#if data.entries.length}
		<Entries entries={data.entries} preview={data.preview} open={data.open ?? true} />
	{:else}
		<p class="muted">Nothing for this day.</p>
	{/if}
	{#if data.gm}
		<a class="button" href="{resolve('/calendar/log/new')}?date={data.date}">Write an entry</a>
	{/if}
</section>

{#if data.gm && data.was && !data.today}
	<form method="POST" action="?/clock">
		<input type="hidden" name="was" value={data.was} />
		<button class="secondary" type="submit">Move the clock to this day</button>
	</form>
{/if}

<style>
	h1 {
		margin-bottom: 0.25rem;
	}
	h2 {
		margin-top: 0;
	}
	section {
		margin-bottom: 1rem;
	}
	.near {
		display: flex;
		gap: 1rem;
		margin-top: 0;
	}
	.tag {
		font-family: 'Segoe UI', system-ui, sans-serif;
		font-weight: 400;
		vertical-align: middle;
	}
</style>
