<script lang="ts">
	import {
		BAND_RULES,
		BANDS,
		CONDITION_RULES,
		CONDITIONS,
		dateText,
		dayText,
		monthOf,
		monthText,
		SEASONS,
		seasonOf
	} from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import Cards from '#lib/calendar/Cards.svelte';
	import Data from '#lib/calendar/Data.svelte';
	import DayRoll from '#lib/calendar/DayRoll.svelte';
	import Entries from '#lib/calendar/Entries.svelte';

	import Undo from '#lib/calendar/Undo.svelte';
	import Weather from '#lib/calendar/Weather.svelte';
	import type { DayWeather } from '#lib/server/weather.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const as = $derived(data.preview ? '?as=player' : '');
	const month = $derived(monthOf(data.date));
	const mine = $derived(
		data.weather && 'held' in data.weather ? (data.weather as DayWeather) : undefined
	);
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
{#if data.hand}<Undo hand={data.hand} />{/if}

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

{#if data.day && (data.weather || data.gm)}
	<section class="card">
		<h2>Weather</h2>
		{#if data.weather}<Weather weather={data.weather} />{:else}<p class="muted">None yet.</p>{/if}
		{#if data.gm}
			<form method="POST" action="?/draw" class="row">
				<input name="card" placeholder="Card" aria-label="A card drawn at the table, if any" />

				<button class={data.weather ? 'secondary' : ''} type="submit">
					{data.weather ? 'Draw again' : 'Draw the weather'}
				</button>
			</form>
			<p class="muted small">
				Leave the card empty and the app draws one. For a card from the table, type “6 of diamonds”,
				“QS” or “red joker”.
			</p>
			{#if data.weather}
				<div class="row">
					<form method="POST" action="?/hold">
						<input type="hidden" name="on" value={mine?.held ? 'no' : 'yes'} />
						<button class="secondary" type="submit">
							{mine?.held ? 'Show it to players' : 'Keep it from players'}
						</button>
					</form>
					<form method="POST" action="?/removeWeather">
						<button class="secondary" type="submit">Delete the weather</button>
					</form>
				</div>
			{/if}
			<details>
				<summary>What the cards mean, {SEASONS[seasonOf(data.date)].name}</summary>
				<Cards season={seasonOf(data.date)} />
			</details>
			<details>
				<summary>Set it by hand</summary>
				<form method="POST" action="?/setWeather">
					<div class="grid">
						<label>
							How cold or warm
							<select name="band" value={mine?.kind.band ?? 'cold'}>
								{#each BANDS as b (b)}
									<option value={b}>{BAND_RULES[b].name}, {BAND_RULES[b].range}</option>
								{/each}
							</select>
						</label>
						<label>
							What weather
							<select name="condition" value={mine?.kind.condition ?? 'clear'}>
								{#each CONDITIONS as c (c)}
									<option value={c}>{CONDITION_RULES[c].name}</option>
								{/each}
							</select>
						</label>
						<label>
							For how many days
							<input name="days" type="number" min="1" max="62" value="1" required />
						</label>
					</div>
					<button type="submit">Set it</button>
				</form>
			</details>
		{/if}
	</section>
{/if}

{#if data.vigor}
	<section class="card">
		<h2>The day's Vigor roll</h2>
		<DayRoll date={data.date} {...data.vigor} />
	</section>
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
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-top: 0.75rem;
	}
	.row button {
		margin: 0;
	}
	.row > input {
		width: 9rem;
	}
	.small {
		font-size: 0.9rem;
		margin: 0.35rem 0 0;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
		gap: 0 1rem;
	}
	details {
		margin-top: 0.75rem;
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
