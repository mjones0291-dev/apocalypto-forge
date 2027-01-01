<script lang="ts">
	import {
		addDays,
		dayText,
		monthAfter,
		monthIn,
		monthOf,
		monthText,
		OPENING,
		type DraftKind
	} from '@sw-char/engine';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Figures from '#lib/community/Figures.svelte';
	import History from '#lib/community/History.svelte';
	import Sheet from '#lib/community/Sheet.svelte';
	import Waiting from '#lib/community/Waiting.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const name = $derived(data.seen?.name ?? data.place?.name ?? '');
	const id = $derived(data.seen?.id ?? data.place?.id ?? '');
	const whole = $derived(data.whole);
	const month = $derived(whole?.state.months.at(-1));
	const feeding = $derived(whole?.state.works.some((w) => w.feeds) ?? false);
	const message = $derived(form?.message ?? '');

	const moon = $derived(data.moon);
	/** By the calendar, where there is one: a month is named for where most of it falls. */
	const firstMonth = $derived(moon ? monthText(monthOf(addDays(moon.last, 14))) : 'November 2046');
	/** The month's own rolls, in the order Section 15 gives. */
	const rolls = $derived([
		{ kind: 'trade', label: 'Trade roll', done: month?.trade },
		{ kind: 'growth', label: 'Morale roll', done: month?.growth },
		{ kind: 'card', label: 'Event card', done: month?.card }
	] as const);
	const others = $derived(
		(
			[
				['weeks', 'Let weeks go by', true],
				['labor', 'Feed the laborers', feeding],
				// In October, or in a month whose name says nothing.
				['restock', 'Autumn restock', (monthIn(month?.label ?? '') ?? 10) === 10],
				['famine', 'Roll for hunger', whole?.state.food === 0],
				['haul', 'Something is brought home', true],
				['council', 'Ask the council', true],
				['gear', 'Draw Coral Phoenix gear', true]
			] satisfies [DraftKind, string, boolean][]
		).filter(([, , on]) => on)
	);
</script>

<svelte:head><title>{name}: community sheet · Character Forge</title></svelte:head>

{#snippet revision()}<input type="hidden" name="revision" value={whole?.revision} />{/snippet}
{#snippet hand(doing: string, on: number, label: string, extra: Record<string, string> = {})}
	<form method="POST" action="?/hand" use:enhance>
		{@render revision()}
		<input type="hidden" name="do" value={doing} />
		<input type="hidden" name="id" value={on} />
		{#each Object.entries(extra) as [k, v] (k)}<input type="hidden" name={k} value={v} />{/each}
		<button class="link" type="submit">{label}</button>
	</form>
{/snippet}
{#snippet acts(kind: 'shortage' | 'lasting' | 'work' | 'pledge', on: number)}
	{#if whole && !whole.draft}
		{#if kind === 'shortage'}
			{@const fuel = whole.state.shortages.find((s) => s.id === on)?.kind === 'fuel'}
			{#if fuel}{@render hand('fixed', on, 'No longer short')}
			{:else}
				{@render hand('fixed', on, 'Runs on salvaged parts', {
					text: 'It runs on salvaged parts.'
				})}
				{@render hand('fixed', on, 'Mended')}
			{/if}
		{:else if kind === 'lasting'}
			{#if whole.state.lasting.find((l) => l.id === on)?.trouble}
				<form method="POST" action="?/begin" use:enhance>
					{@render revision()}
					<input type="hidden" name="kind" value="trouble" />
					<input type="hidden" name="of" value={on} />
					<button class="link" type="submit">Roll against it</button>
				</form>
			{/if}
			{@render hand('over', on, 'It is over')}
		{:else if kind === 'work'}
			{@render hand('finished', on, 'Finished, Morale up', { raise: 'yes' })}
			{@render hand('finished', on, 'Finished')}
			{@render hand('abandoned', on, 'Give it up')}
		{:else}
			{@render hand('pledged', on, 'Kept', { kept: 'yes' })}
			{@render hand('pledged', on, 'Broken or let go')}
		{/if}
	{/if}
{/snippet}

<p>
	<a href="{resolve('/world/[id]', { id })}{data.preview ? '?as=player' : ''}">{name}</a>
</p>
{#if data.preview}
	<p class="card notice">
		{#if data.seen}This is what players see.{:else}Players do not see this sheet: to them it does
			not exist.{/if}
		<a href={resolve('/world/[id]/community', { id })}>Back to your own view</a>
	</p>
{/if}

{#if data.seen}
	<h1>{name}: community sheet</h1>
	<Sheet sheet={data.seen} />
	<History history={data.seen.history} />
{:else if whole}
	<div class="title">
		<div>
			<h1>{name}: community sheet</h1>
			<p>
				{#if whole.shared && whole.placeShared}<span class="tag open">Players see it</span>
				{:else}<span class="tag gm">Only you see it</span>{/if}
				<a href="{resolve('/world/[id]/community', { id })}?as=player">See as a player</a>
			</p>
		</div>
		<form method="POST" action="?/share" use:enhance>
			<input type="hidden" name="on" value={whole.shared ? 'no' : 'yes'} />
			<button class="secondary" type="submit">
				{whole.shared ? 'Hide from players' : 'Share with players'}
			</button>
		</form>
	</div>
	{#if whole.shared && !whole.placeShared}
		<p class="card notice">
			The sheet is shared, but {name} itself is not, so players see neither. Share it on
			<a href={resolve('/world/[id]', { id })}>its own page</a>.
		</p>
	{/if}
	<p class="muted small">
		Players see all of a shared sheet and what has happened on it. They never see your notes, or a
		roll you have not accepted.
	</p>
	{#if message && !whole.draft}<p class="error" role="alert">{message}</p>{/if}

	{#if whole.draft}
		<Waiting draft={whole.draft} revision={whole.revision} look={form?.look ?? false} {message} />
	{:else}
		<section class="card">
			<h2>{month?.label ?? 'No month begun yet'}</h2>
			{#if month}
				<ol>
					{#each rolls as r (r.kind)}
						<li>
							<form method="POST" action="?/begin" use:enhance>
								{@render revision()}
								<input type="hidden" name="kind" value={r.kind} />
								<button class={r.done ? 'link' : 'secondary'} type="submit">
									{r.done ? `${r.label} again` : r.label}
								</button>
							</form>
							{#if r.done}<span>{r.done}</span>{/if}
						</li>
					{/each}
				</ol>
			{/if}
			<div class="row">
				{#each others as [kind, label] (kind)}
					<form method="POST" action="?/begin" use:enhance>
						{@render revision()}
						<input type="hidden" name="kind" value={kind} />
						<button class="secondary" type="submit">{label}</button>
					</form>
				{/each}
			</div>
			{#key month?.label}
				<form method="POST" action="?/hand" class="row" use:enhance>
					{@render revision()}
					<input type="hidden" name="do" value="month" />
					<label for="month">{month ? 'Next new moon' : 'First month'}</label>
					<input
						id="month"
						name="text"
						maxlength="60"
						required
						value={month ? monthAfter(month.label) : firstMonth}
						autocomplete="off"
					/>
					<button type="submit">Begin the month</button>
				</form>
			{/key}
			{#if moon}
				<p class="muted small">
					By the <a href={resolve('/calendar')}>calendar</a> it is {dayText(
						moon.today
					)}{moon.last === moon.today
						? ', a new moon'
						: `. The last new moon was on ${dayText(moon.last)}`}. The next falls on {dayText(
						moon.next
					)}.
				</p>
			{/if}
		</section>
	{/if}

	<Sheet sheet={whole.sheet} {acts} />

	{#if !whole.draft}
		<section class="card">
			<h2>Change by hand</h2>
			<details>
				<summary>The figures</summary>
				{#key whole.revision}
					<form
						method="POST"
						action="?/hand"
						use:enhance={() =>
							({ update }) =>
								update({ reset: false })}
					>
						{@render revision()}
						<input type="hidden" name="do" value="set" />
						<Figures figures={whole.state} />
						<label for="why">What happened, for everyone who sees the sheet</label>
						<input id="why" name="text" maxlength="300" autocomplete="off" />
						<label for="aside">Note for yourself</label>
						<input id="aside" name="gmNote" maxlength="2000" autocomplete="off" />
						<button type="submit">Change them</button>
					</form>
				{/key}
			</details>
			<details>
				<summary>A large work</summary>
				<form method="POST" action="?/hand" class="row" use:enhance>
					{@render revision()}
					<input type="hidden" name="do" value="work" />
					<input
						name="text"
						maxlength="120"
						required
						placeholder="What is built"
						aria-label="What is built"
						autocomplete="off"
					/>
					<input
						class="num"
						name="weeks"
						type="number"
						min="0"
						max="999"
						placeholder="Weeks"
						aria-label="Weeks of work, if you keep count"
					/>
					<label class="tick">
						<input type="checkbox" name="feeds" checked /> Its laborers eat 2d6 food-days a month
					</label>
					<button class="secondary" type="submit">Begin it</button>
				</form>
			</details>
			<details>
				<summary>A promise</summary>
				<form method="POST" action="?/hand" class="row" use:enhance>
					{@render revision()}
					<input type="hidden" name="do" value="pledge" />
					<select name="by" aria-label="Who promises">
						<option value="community">By the community</option>
						<option value="others">To the community</option>
					</select>
					<input
						name="text"
						maxlength="300"
						required
						placeholder="What is promised"
						aria-label="What is promised"
						autocomplete="off"
					/>
					<button class="secondary" type="submit">Add it</button>
				</form>
			</details>
			<details>
				<summary>A line in the history</summary>
				<form method="POST" action="?/hand" class="row" use:enhance>
					{@render revision()}
					<input type="hidden" name="do" value="note" />
					<input
						name="text"
						maxlength="2000"
						required
						placeholder="For everyone who sees the sheet"
						aria-label="Line for the history"
						autocomplete="off"
					/>
					<button class="secondary" type="submit">Write it</button>
				</form>
			</details>
		</section>
	{/if}

	<section class="card gm-only">
		<h2>Your notes <span class="tag gm">Never shared</span></h2>
		<form
			method="POST"
			action="?/notes"
			use:enhance={() =>
				({ update }) =>
					update({ reset: false })}
		>
			{@render revision()}
			<textarea
				name="notes"
				rows="4"
				maxlength="60000"
				aria-label="Your notes"
				value={whole.gmNotes}></textarea>
			<button class="secondary" type="submit">Save notes</button>
		</form>
	</section>

	<History history={whole.sheet.history} asides={whole.asides} />
	{#if whole.canUndo && !whole.draft}
		<form method="POST" action="?/undo" use:enhance>
			{@render revision()}
			<button class="secondary" type="submit">
				Undo the last: {whole.sheet.history.at(-1)?.title}
			</button>
		</form>
	{:else if !whole.canUndo && !whole.draft}
		<form method="POST" action="?/remove">
			<button class="secondary" type="submit">Remove this sheet</button>
		</form>
	{/if}
{:else if data.place && !data.preview}
	<h1>{name}: community sheet</h1>
	{#if data.place.kind === 'place'}
		<p class="muted">
			{name} has no sheet yet. These are Radio Hill's figures at the start of play; change them to how
			things stand. Only you see the sheet until you share it.
		</p>
		{#if message}<p class="error" role="alert">{message}</p>{/if}
		<form
			method="POST"
			action="?/start"
			class="card"
			use:enhance={() =>
				({ update }) =>
					update({ reset: false })}
		>
			<Figures figures={OPENING} />
			<button type="submit">Start the sheet</button>
		</form>
	{:else}
		<p class="card">Only a place has a community sheet.</p>
	{/if}
{/if}

<style>
	.title h1 {
		margin-bottom: 0;
	}
	h2 {
		margin-top: 0;
	}
	section {
		margin-bottom: 1rem;
	}
	.title {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0 1rem;
	}
	.title p {
		margin: 0.25rem 0;
	}
	.small {
		font-size: 0.9rem;
	}
	.gm-only {
		border-left: 4px solid var(--warn);
	}
	ol {
		padding-left: 1.25rem;
		margin: 0 0 0.75rem;
	}
	ol li {
		padding: 0.25rem 0;
	}
	ol form {
		display: inline-block;
		margin-right: 0.75rem;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-top: 0.75rem;
	}
	.row button,
	.row label,
	ol button {
		margin: 0;
	}
	.row input:not(.num, [type='checkbox']) {
		flex: 1 1 12rem;
		width: auto;
	}
	.row select {
		width: auto;
	}
	.row .num {
		width: 6rem;
	}
	.tick {
		font-weight: 400;
	}
	details {
		border-top: 1px solid var(--rule);
		padding: 0.4rem 0;
	}
	summary {
		cursor: pointer;
	}
</style>
