<script lang="ts">
	import { dateText, dayText, SEASONS, timeText, WEEKDAYS, type Season } from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import Cards from '#lib/calendar/Cards.svelte';
	import Data from '#lib/calendar/Data.svelte';
	import Moon from '#lib/calendar/Moon.svelte';

	import Undo from '#lib/calendar/Undo.svelte';
	import Weather from '#lib/calendar/Weather.svelte';
	import { lightText } from '#lib/calendar/words.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const now = $derived(data.now);
	const as = $derived(data.preview ? '?as=player' : '');
	const was = $derived(now ? `${now.date} ${now.time}` : '');
	const station = $derived(data.calendar?.station ?? data.suggested?.station);
	const moves = [
		['hour', 'An hour on'],
		['sunrise', 'To sunrise'],
		['sunset', 'To sunset'],
		['day', 'A day on']
	] as const;
	const passing = $derived(data.passing);
	const some = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
	const query = $derived(data.month ? `&month=${data.month.id}` : '');
	const log = $derived((data.weeks ?? []).flat().filter((d) => d.inside && d.log.length));
</script>

<svelte:head><title>Calendar · Character Forge</title></svelte:head>

{#snippet place()}
	{#if station}
		<label for="name">Place the sun and moon are worked out for</label>
		<input id="name" name="name" maxlength="120" required value={station.name} autocomplete="off" />
		<div class="grid">
			<div>
				<label for="lat">Latitude, north positive</label>
				<input id="lat" name="lat" type="number" step="any" required value={station.lat} />
			</div>
			<div>
				<label for="lon">Longitude, east positive</label>
				<input id="lon" name="lon" type="number" step="any" required value={station.lon} />
			</div>
			<div>
				<label for="utc">Hours from UTC</label>
				<input id="utc" name="utc" type="number" step="0.25" required value={station.utc} />
			</div>
		</div>
		<label class="tick">
			<input type="checkbox" name="daylight" value="yes" checked={station.daylight} />
			<span>The clock goes forward for daylight saving time, from March to November</span>
		</label>
	{/if}
{/snippet}

<h1>Calendar</h1>
{#if data.preview}
	<p class="card notice">
		{#if now}This is what players see.{:else}Players do not see the calendar yet.{/if}
		<a href={resolve('/calendar')}>Back to your own view</a>
	</p>
{/if}
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
{#if data.hand}<Undo hand={data.hand} {query} />{/if}

{#if now && data.weeks}
	<section class="card">
		<div class="title">
			<div>
				<h2>{dateText(now.date)}, {timeText(now.time)}</h2>
				<p>{lightText(now.light, data.weather)}.</p>
			</div>
			{#if data.gm}
				<form method="POST" action="?/open">
					<input type="hidden" name="on" value={data.calendar?.shared ? 'no' : 'yes'} />
					<button class="secondary" type="submit">
						{data.calendar?.shared ? 'Close to players' : 'Open to players'}
					</button>
				</form>
			{/if}
		</div>
		{#if data.weather}
			<div class="weather"><Weather weather={data.weather} /></div>
		{/if}
		<Data day={now.today} place={now.place} />
		{#if data.gm}
			<div class="row moves">
				{#each moves as [move, label] (move)}
					<form method="POST" action="?/move">
						<input type="hidden" name="was" value={was} />
						<input type="hidden" name="move" value={move} />
						<button class="secondary" type="submit">{label}</button>
					</form>
				{/each}
			</div>
			<form method="POST" action="?/clock" class="row">
				<input type="hidden" name="was" value={was} />
				<input
					type="date"
					name="date"
					min="1900-01-01"
					max="2199-12-31"
					required
					value={now.date}
					aria-label="Date"
				/>
				<input type="time" name="time" required value={now.time} aria-label="Time" />
				<button class="secondary" type="submit">Set the clock</button>
			</form>
			{#if !data.weather}
				<form method="POST" action="?/draw{query}" class="row draw">
					<input type="hidden" name="date" value={now.date} />

					<button type="submit">Draw today's weather</button>
				</form>
			{/if}
			<p class="muted small">
				{#if data.calendar?.shared}<span class="tag open">Open to players</span>
					They see the date and time, the astronomical data, the weather up to today, and the log entries
					you have shared, each once the clock reaches it.
				{:else}<span class="tag gm">Only you see it</span>
					Open it, and players see the date and time, the astronomical data, the weather up to today,
					and the log entries you have shared, each once the clock reaches it.{/if}
				<a href="{resolve('/calendar')}?as=player">See as a player</a>
			</p>
		{/if}
	</section>

	{#if passing}
		<section class="card">
			<h2>The passing of time</h2>
			{#if passing.waits}
				<p>
					A list of what falls due is waiting. Nothing in it has happened yet.
					<a class="button" href={resolve('/calendar/pass')}>Look it over</a>
				</p>
			{:else}
				<p class="muted small">
					Say how far the clock goes, and everything that falls due until then comes in one list:
					weather, rations and fodder, rest and healing, and the weeks and months of each community.
					Accept it, and one undo takes back the whole of it.
				</p>
				{#if passing.counted?.days}
					<form method="POST" action="?/pass" class="row">
						<input type="hidden" name="was" value={was} />
						<p class="counted">
							{some(passing.counted.days, 'day')}
							{passing.counted.days === 1 ? 'has' : 'have'} gone by since {dayText(
								passing.counted.since
							)} that nothing has been counted for.
						</p>
						<button class="secondary" type="submit" name="days" value="0">
							List what fell due
						</button>
					</form>
				{/if}
				<form method="POST" action="?/pass" class="row">
					<input type="hidden" name="was" value={was} />
					<button type="submit" name="days" value="1">Pass a day</button>
					<button class="secondary" type="submit" name="days" value="7">Pass a week</button>
				</form>
				<form method="POST" action="?/pass" class="row">
					<input type="hidden" name="was" value={was} />
					<label for="pass-date">Pass time to</label>
					<input
						id="pass-date"
						type="date"
						name="date"
						min={now.date}
						max="2199-12-31"
						required
						value={passing.tomorrow}
					/>
					<input type="time" name="time" required value={now.time} aria-label="Time it goes to" />
					<button class="secondary" type="submit">List what falls due</button>
					<details class="since">
						<summary>Count from another day</summary>
						<label for="since">Count from</label>
						<input id="since" type="date" name="since" aria-describedby="since-help" />
						<p id="since-help" class="muted small">
							Left empty, it goes on from {passing.counted
								? dayText(passing.counted.since)
								: 'today'}. Nothing falls due for the days before the one you choose.
						</p>
					</details>
				</form>
			{/if}
			<p>
				{#if passing.party}
					{@const p = passing.party}
					Rations: <strong>{some(p.rations, 'person-day')}</strong>{p.people
						? `, ${some(Math.floor(p.rations / p.people), 'day')} for ${p.people}`
						: ''}. Fodder: <strong>{some(p.fodder, 'horse-day')}</strong>{p.horses
						? `, ${some(Math.floor(p.fodder / p.horses), 'day')} for ${p.horses}`
						: ''}.
				{:else}The party's rations and fodder are not being counted.{/if}
			</p>
			<details>
				<summary>
					{passing.party ? "Change the party's stores" : "Count the party's stores"}
				</summary>
				<form method="POST" action="?/party">
					<label for="group">Who rests, heals and eats together</label>
					<select id="group" name="group" value={passing.party?.group ?? ''}>
						<option value="">Every player character</option>
						{#each passing.groups as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
					</select>
					<div class="grid">
						{#each [['people', 'People to feed', passing.party?.people ?? passing.heroes, '1'], ['rations', 'Rations, in person-days', passing.party?.rations ?? 0, 'any'], ['horses', 'Horses to feed', passing.party?.horses ?? 0, '1'], ['fodder', 'Fodder, in horse-days', passing.party?.fodder ?? 0, 'any']] as const as [name, label, value, step] (name)}
							<div>
								<label for={name}>{label}</label>
								<input id={name} {name} type="number" min="0" {step} required {value} />
							</div>
						{/each}
					</div>
					<button type="submit">Save</button>
					{#if passing.party}
						<button class="link" type="submit" formaction="?/noParty" formnovalidate>
							Stop counting them
						</button>
					{/if}
				</form>
			</details>
		</section>
	{/if}

	<div class="title month">
		<h2>{data.month.name}</h2>
		<p class="row">
			{#each [data.month.before, data.month.after] as m, i (i)}
				{#if m}<a href="{resolve('/calendar')}?month={m.month}{data.preview ? '&as=player' : ''}">
						{m.name}
					</a>{/if}
			{/each}
			<a href="{resolve('/calendar/log')}{as}">The whole log</a>
		</p>
	</div>
	<table>
		<thead>
			<tr>
				{#each WEEKDAYS as d (d)}
					<th scope="col">
						<span class="long">{d}</span><span class="short">{d.slice(0, 2)}</span>
					</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each data.weeks as week (week[0]!.date)}
				<tr>
					{#each week as d (d.date)}
						<td class={{ outside: !d.inside, today: d.date === now.date }}>
							<div class="head">
								<a
									href="{resolve('/calendar/[date]', { date: d.date })}{as}"
									aria-label="{dayText(d.date)}{d.date === now.date ? ', today' : ''}{d.log.length
										? `, ${d.log.length} in the log`
										: ''}"
								>
									{Number(d.date.slice(8))}
								</a>
								{#if d.phase}<Moon phase={d.phase} />{/if}
								{#if d.log.length}<span class="count" aria-hidden="true">{d.log.length}</span>{/if}
							</div>
							{#if d.season}<div class="season">{d.season}</div>{/if}
							{#if d.weather}<div class="season">
									{d.weather.name}, {d.weather.band.toLowerCase()}
								</div>{/if}
							<ul>
								{#each d.log.slice(0, 3) as e (e.id)}
									<li>
										<a
											class={{ hidden: e.hidden }}
											href="{resolve('/calendar/[date]', { date: d.date })}{as}#{e.id}"
										>
											{e.title}
										</a>
									</li>
								{/each}
								{#if d.log.length > 3}<li class="muted">{d.log.length - 3} more</li>{/if}
							</ul>
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
	</table>

	{#if log.length}
		<section class="card small-only">
			<h2>In the log</h2>
			<ul>
				{#each log as d (d.date)}
					{#each d.log as e (e.id)}
						<li>
							<span class="muted">{dayText(d.date)}:</span>
							<a href="{resolve('/calendar/[date]', { date: d.date })}{as}#{e.id}">{e.title}</a>
						</li>
					{/each}
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.gm}
		<p>
			<a class="button" href={resolve('/calendar/log/new')}>Write a log entry</a>
		</p>
		<details>
			<summary>Draw the weather for many days</summary>
			<form method="POST" action="?/draw{query}" class="card">
				<p class="muted small first">
					One card for each day that has no weather yet, {data.most} days at most. A Joker's storm takes
					the days after it too, but no day you set by hand. It is all one step, so one undo takes it
					back. Players see no day before the clock reaches it.
				</p>
				<div class="grid">
					<div>
						<label for="from">From</label>
						<input id="from" name="date" type="date" required value={now.date} />
					</div>
					<div>
						<label for="through">Through</label>
						<input id="through" name="through" type="date" required value={data.through} />
					</div>
				</div>

				<button type="submit">Draw</button>
			</form>
		</details>
		<details>
			<summary>What the cards mean, by season</summary>
			<div class="card">
				{#each Object.keys(SEASONS) as season (season)}<Cards season={season as Season} />{/each}
			</div>
		</details>
		<details>
			<summary>The place and its clock</summary>
			<form method="POST" action="?/settings" class="card">
				{@render place()}
				<button type="submit">Save</button>
			</form>
		</details>
		<details>
			<summary>Delete the calendar</summary>
			<form method="POST" action="?/remove" class="card">
				<p class="first">
					The clock, all the weather, all the days' Vigor rolls and the party's stores go, and the
					Fatigue those rolls gave is taken back. The log stays, and so does what time has done to
					characters and communities. It can be undone here, until you empty the
					<a href={resolve('/calendar/history')}>list of all that has been done</a>.
				</p>
				<button type="submit">Delete the calendar</button>
			</form>
		</details>
	{/if}
{:else if data.suggested}
	<p>
		Set the date to start the calendar. Only you see it until you open it to players. All of this
		can be changed later.
	</p>
	<form method="POST" action="?/settings" class="card">
		<div class="grid">
			<div>
				<label for="date">The date in the campaign</label>
				<input
					id="date"
					name="date"
					type="date"
					min="1900-01-01"
					max="2199-12-31"
					required
					value={data.suggested.date}
				/>
			</div>
			<div>
				<label for="time">Time</label>
				<input id="time" name="time" type="time" required value={data.suggested.time} />
			</div>
		</div>
		{@render place()}
		<button type="submit">Start the calendar</button>
	</form>
{:else if !data.preview}
	<p class="card">The GM has not opened the calendar yet.</p>
{/if}

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin: 0;
	}
	.title {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.5rem 1rem;
	}
	.title p {
		margin: 0.25rem 0 0.75rem;
	}
	.title button {
		margin: 0;
	}
	.month {
		align-items: baseline;
	}
	.month p {
		margin: 0 0 0.5rem;
		gap: 0.25rem 1rem;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}
	.weather {
		margin: 0 0 1rem;
	}
	.draw {
		margin-top: 0.75rem;
	}
	.first {
		margin-top: 0;
	}
	.counted {
		margin: 0;
		flex: 1 1 16rem;
	}
	section form.row {
		margin: 0 0 0.75rem;
	}
	section form.row label {
		margin: 0;
	}
	.since {
		flex-basis: 100%;
	}
	.moves {
		margin: 1rem 0 0.5rem;
	}
	.row button {
		margin: 0;
	}
	.row input {
		width: auto;
	}
	.small {
		font-size: 0.9rem;
		margin: 0.75rem 0 0;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
		gap: 0 1rem;
	}
	.tick {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		font-weight: normal;
	}
	table {
		table-layout: fixed;
		background: var(--card);
		margin-bottom: 1rem;
	}
	th,
	td {
		border: 1px solid var(--rule);
		padding: 0.3rem 0.4rem;
	}
	th {
		font-size: 0.85rem;
		overflow: hidden;
	}
	.short {
		display: none;
	}
	td {
		height: 5.5rem;
		overflow-wrap: anywhere;
	}
	.outside {
		opacity: 0.55;
	}
	.today {
		opacity: 1;
		background: #fff;
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		align-items: center;
	}
	.head a {
		font-weight: 600;
	}
	.count {
		display: none;
	}
	.season {
		font-size: 0.75rem;
		color: var(--muted);
	}
	td ul {
		list-style: none;
		margin: 0.2rem 0 0;
		padding: 0;
		font-size: 0.8rem;
		line-height: 1.25;
	}
	td li {
		margin-bottom: 0.2rem;
	}
	a.hidden {
		font-style: italic;
	}
	.small-only {
		display: none;
	}
	.small-only ul {
		margin: 0.5rem 0 0;
		padding-left: 1.25rem;
	}
	@media (max-width: 700px) {
		.long,
		td ul,
		.season {
			display: none;
		}
		.short {
			display: inline;
		}
		td {
			height: 3.25rem;
			padding: 0.2rem;
		}
		.head {
			gap: 0.15rem;
		}
		.count {
			display: inline-block;
			min-width: 1.1rem;
			padding: 0 0.25rem;
			border-radius: 999px;
			background: var(--accent);
			color: var(--accent-ink);
			font-size: 0.7rem;
			text-align: center;
		}
		.small-only {
			display: block;
		}
	}
</style>
