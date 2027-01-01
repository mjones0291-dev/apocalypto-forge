<script lang="ts">
	import { dateText, dayText } from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import Entries from '#lib/calendar/Entries.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const as = $derived(data.preview ? '?as=player' : '');
</script>

<svelte:head><title>Log · Character Forge</title></svelte:head>

<p><a href="{resolve('/calendar')}{as}">Calendar</a></p>
<h1>Log</h1>
{#if data.preview}
	<p class="card notice">
		This is what players see. <a href={resolve('/calendar/log')}>Back to your own view</a>
	</p>
{:else if data.gm}
	<p class="muted">
		What has happened in the campaign, the newest day first. Only you see an entry until you share
		it.
		<a href="{resolve('/calendar/log')}?as=player">See as a player</a>
	</p>
	<p><a class="button" href={resolve('/calendar/log/new')}>Write an entry</a></p>
{/if}
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

{#if data.days.length || data.q}
	<form method="GET" class="row" role="search">
		{#if data.preview}<input type="hidden" name="as" value="player" />{/if}
		<input type="search" name="q" value={data.q} aria-label="Search the log" placeholder="Search" />
		<button class="secondary" type="submit">Search</button>
		{#if data.q}<a href="{resolve('/calendar/log')}{as}">Show all</a>{/if}
	</form>
	{#if !data.days.length}<p>Nothing has “{data.q}” in it.</p>{/if}
	{#each data.days as d (d.date)}
		<section class="card">
			<h2>
				<a href="{resolve('/calendar/[date]', { date: d.date })}{as}">{dateText(d.date)}</a>
			</h2>
			<Entries entries={d.entries} preview={data.preview} open={data.open} />
		</section>
	{/each}
{:else}
	<p class="card">Nothing here yet.</p>
{/if}

{#if data.removed.length}
	<details>
		<summary>Removed ({data.removed.length})</summary>
		<ul>
			{#each data.removed as r (r.id)}
				<li>
					{r.title} <span class="muted">{dayText(r.date)}</span>
					<form method="POST" action="?/restore" class="inline">
						<input type="hidden" name="id" value={r.id} />
						<button class="link" type="submit" aria-label="Bring back {r.title}">Bring back</button>
					</form>
					<form method="POST" action="?/purge" class="inline">
						<input type="hidden" name="id" value={r.id} />
						<button class="link" type="submit" aria-label="Delete {r.title} for good">
							Delete for good
						</button>
					</form>
				</li>
			{/each}
		</ul>
		<form method="POST" action="?/purge">
			<button class="secondary" type="submit">Delete all of these for good</button>
		</form>
		<p class="muted">There is no way back from deleting for good.</p>
	</details>
{/if}

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
		font-size: 1.15rem;
	}
	.button {
		margin-top: 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-bottom: 1rem;
	}
	.row input {
		flex: 1 1 12rem;
		width: auto;
	}
	.row button {
		margin: 0;
	}
</style>
