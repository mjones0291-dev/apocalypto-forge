<script lang="ts">
	import { cardText, dayText, monthText, timeText } from '@sw-char/engine';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Waiting from '#lib/community/Waiting.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const list = $derived(data.list);
	const some = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
	const NAMES = {
		month: 'The month begins',
		trade: 'Trade roll',
		growth: 'Morale roll',
		card: 'Event card',
		weeks: 'The weeks',
		labor: 'Feeding the laborers',
		restock: 'Autumn restock',
		famine: 'Roll for hunger',
		trouble: 'Trouble',
		council: 'The council',
		haul: 'Brought home',
		gear: 'Gear'
	} as const;
	const FATIGUE = ['none', 'Fatigued', 'Exhausted', 'Incapacitated'];

	/** The days without weather, month by month. */
	const months = $derived.by(() => {
		const out: { month: string; days: { date: string; on: boolean }[] }[] = [];
		for (const d of list?.weather ?? []) {
			const month = monthText(d.date.slice(0, 7));
			if (out.at(-1)?.month !== month) out.push({ month, days: [] });
			out.at(-1)!.days.push(d);
		}
		return out;
	});

	let whole = $state<HTMLFormElement>();
	let busy = $state(false);
	/** A choice made while the last was on its way. */
	let more = false;
	/** Something has been typed that the list does not count yet. */
	let typed = $state(false);

	/** Ticks count at once; what is typed waits for its button. */
	function chosen(e: Event) {
		const t = e.target;
		if (!(t instanceof HTMLInputElement) || t.type !== 'checkbox') return;
		if (busy) more = true;
		else whole?.requestSubmit(whole.querySelector<HTMLButtonElement>('.work'));
	}
	function allDays(on: boolean) {
		for (const box of whole?.querySelectorAll<HTMLInputElement>('input[name=weather]') ?? [])
			box.checked = on;
		whole?.requestSubmit(whole.querySelector<HTMLButtonElement>('.work'));
	}
	function typing(e: Event) {
		const t = e.target;
		if (t instanceof HTMLInputElement && !['checkbox', 'radio'].includes(t.type)) typed = true;
	}
	$effect(() => {
		// A new list has counted all of it. One that was refused brings none.
		void data.list;
		typed = false;
	});
</script>

<svelte:head><title>The passing of time · Character Forge</title></svelte:head>

{#snippet pick(sheet: string, key: string, on: boolean, label: string)}
	<form method="POST" action="?/pick" use:enhance>
		<input type="hidden" name="sheet" value={sheet} />
		<input type="hidden" name="key" value={key} />
		<input type="hidden" name="on" value={on ? 'no' : 'yes'} />
		<button class="link" type="submit" aria-label="{on ? 'Leave out' : 'Take'}: {label}">
			{on ? 'Leave it out' : 'Take it'}
		</button>
	</form>
{/snippet}

<p><a href={resolve('/calendar')}>Calendar</a></p>
<h1>The passing of time</h1>
{#if form?.message}<p class="error refused" role="alert">{form.message}</p>{/if}

{#if list}
	<p>
		{#if list.days}From {dayText(list.from)} to {dayText(list.to.date)}, {timeText(list.to.time)}:
			<strong>{some(list.days, 'day')}</strong>.
		{:else}To {dayText(list.to.date)}, {timeText(list.to.time)}.{/if}
		Nothing here has happened yet. What you leave out does not fall due again.
	</p>

	<div oninput={typing} role="presentation">
		<form
			bind:this={whole}
			method="POST"
			action="?/amend"
			onchange={chosen}
			use:enhance={() => {
				busy = true;
				return async ({ update }) => {
					await update({ reset: false });
					busy = false;
					if (more) {
						more = false;
						whole?.requestSubmit(whole.querySelector<HTMLButtonElement>('.work'));
					}
				};
			}}
		>
			<!-- First, so that Enter works it out and rolls nothing again. -->
			<button class="work unseen" type="submit" tabindex="-1" aria-hidden="true">
				Work it out
			</button>
			{#if list.rations || list.fodder}
				<section class="card">
					<h2>Rations and fodder</h2>
					{#each [['rations', list.rations, 'person-day', 'Rations are eaten'], ['fodder', list.fodder, 'horse-day', 'Fodder is eaten']] as const as [name, s, unit, label] (name)}
						{#if s}
							<input type="hidden" name="store" value={name} />
							<div class="row">
								<label class="tick">
									<input type="checkbox" name="on-{name}" checked={s.on} />
									<span>{label}</span>
								</label>
								{#key list.seen}
									<input
										class="num"
										type="number"
										min="0"
										step="any"
										name="amount-{name}"
										value={s.amount}
										disabled={!s.on}
										aria-label="{label}: how much, in {unit}s"
									/>
								{/key}
								<span>{unit}s; {s.left} left.</span>
								{#if s.short}<strong class="warn">Short by {some(s.short, unit)}.</strong>{/if}
							</div>
						{/if}
					{/each}
					<p class="muted small">
						{[
							list.rations && 'Leave the rations out for days they were fed by somebody else.',
							list.fodder &&
								'Fodder is counted for the days from December to February, when there is no grazing.',
							list.rations?.short &&
								"Short rations or none count against the day's Vigor roll, on that day's own page."
						]
							.filter(Boolean)
							.join(' ')}
					</p>
				</section>
			{/if}

			{#if list.people.length}
				<section class="card">
					<h2>Rest and healing</h2>
					{#each list.people as p (p.id)}
						<div class="person">
							<h3><a href={resolve('/characters/[id]', { id: p.id })}>{p.name}</a></h3>
							{#if p.busy}
								<p class="muted">
									In a fight, which keeps track of Wounds and Fatigue. They are left as they are.
								</p>
							{:else}
								{#if p.before.fatigue}
									{#if p.nights}
										<input type="hidden" name="rest" value={p.id} />
										<div class="row">
											<label class="tick">
												<input type="checkbox" name="rests-{p.id}" checked={p.rests} />
												<span>Slept warm and fed, and recovers</span>
											</label>
											{#key list.seen}
												<input
													class="num"
													type="number"
													min="0"
													max="3"
													name="levels-{p.id}"
													value={p.levels}
													disabled={!p.rests}
													aria-label="{p.name}: levels of Fatigue recovered"
												/>
											{/key}
											<span>
												of Fatigue: {FATIGUE[p.before.fatigue]} to {FATIGUE[p.after.fatigue]}.
											</span>
										</div>
									{:else}<p class="muted">
											{FATIGUE[p.before.fatigue]}, with no night's sleep since.
										</p>{/if}
								{/if}
								{#if p.before.wounds && p.every && p.from}
									<input type="hidden" name="heal" value={p.id} />
									<input type="hidden" name="rolls-{p.id}" value={p.rolls.length} />
									<label class="tick">
										<input type="checkbox" name="heals-{p.id}" checked={p.heals} />
										<span>
											Heals naturally: {some(p.before.wounds, 'Wound')}{p.rolls.length
												? ` to ${p.after.wounds}`
												: `, and no roll due yet`}{p.before.out && !p.after.out ? '. Up again' : ''}
										</span>
									</label>
									{#if p.rolls.length}
										<ol class={{ off: !p.heals }}>
											{#each p.rolls as r, i (i)}
												<li>
													{dayText(r.date)}: <strong>{r.total}</strong>,
													{r.crit
														? 'a Critical Failure: one Wound more'
														: r.healed
															? `${some(r.healed, 'Wound')} healed`
															: 'no change'}
													<br /><span class="muted small">
														{r.dice}{r.mods ? `; ${r.mods}` : ''}
													</span>
													{#key list.seen}
														<span class="again">
															<input
																name="die-{p.id}-{i}"
																inputmode="numeric"
																placeholder="Vigor"
																aria-label="{p.name}, {dayText(r.date)}: what the Vigor die came to"
															/>
															<input
																name="wild-{p.id}-{i}"
																inputmode="numeric"
																placeholder="Wild"
																aria-label="{p.name}, {dayText(r.date)}: what the Wild Die came to"
															/>
															{#if !r.crit}<button
																	class="link"
																	type="submit"
																	formaction="?/reroll"
																	name="again"
																	value="{p.id} {i}"
																	aria-label="{p.name}, {dayText(r.date)}: roll again with a Benny"
																>
																	Again, with a Benny
																</button>{/if}
														</span>
													{/key}
												</li>
											{/each}
										</ol>
									{/if}
									{#if p.dying}
										<p class="warn">
											Incapacitated: from here a Vigor roll every 12 hours, and a failure is death
											(SWADE p. 96). The app makes none of these rolls.
										</p>
									{/if}
									{#key list.seen}
										<div class="row small">
											<label>
												Every {some(p.every, 'day')} from
												<input
													type="date"
													name="from-{p.id}"
													max={list.to.date}
													value={p.from}
													required
												/>
											</label>
											<label>
												Support and the like
												<input
													class="num"
													type="number"
													min="-20"
													max="20"
													name="other-{p.id}"
													value={p.other ?? ''}
													placeholder="0"
												/>
											</label>
										</div>
									{/key}
								{/if}
								{#each p.notes as n (n)}<p class="muted small">{n}.</p>{/each}
							{/if}
						</div>
					{/each}
					<p class="muted small">
						Radiation Wounds do not heal this way: leave them out. A Benny for a new roll, and the
						injury that went with a healed Wound, have to be taken off on the character's page.
					</p>
				</section>
			{/if}

			{#if months.length}
				<section class="card">
					<h2>Weather</h2>
					<p class="muted small">
						Tick the days to draw a card for, such as days on the road. They are drawn when you
						accept the list.
						<button class="link" type="button" onclick={() => allDays(true)}>All of them</button>
						<button class="link" type="button" onclick={() => allDays(false)}>None</button>
					</p>
					{#each months as m (m.month)}
						<fieldset>
							<legend>{m.month}</legend>
							{#each m.days as d (d.date)}
								<label class="day">
									<input
										type="checkbox"
										name="weather"
										value={d.date}
										checked={d.on}
										aria-label={dayText(d.date)}
									/>
									{Number(d.date.slice(8))}
								</label>
							{/each}
						</fieldset>
					{/each}
				</section>
			{/if}

			<label class="tick log">
				<input type="checkbox" name="log" checked={list.log} />
				<span>Write what happened in the log, for you alone</span>
			</label>
			<button class="secondary" type="submit" disabled={busy}>Work it out</button>
		</form>

		{#each list.places as p (p.id)}
			<section class="card">
				<div class="head">
					<h2>
						<a href={resolve('/world/[id]/community', { id: p.id })}>{p.name}</a>
					</h2>
					{@render pick(p.id, '', !p.off, p.name)}
				</div>
				{#if p.off}<p class="muted">Left out: the days go by without anything on its sheet.</p>
				{:else}
					<p>Food-days: {p.food.from} to <strong>{p.food.to}</strong>.</p>
					{#if p.waiting}
						<p class="error">
							A roll is waiting on its sheet. Accept it or drop it there first, or leave
							{p.name} out.
						</p>
					{/if}
					<ol class="dues">
						{#each p.items as i (i.key)}
							<li>
								<div class="head">
									<h3>
										{NAMES[i.kind]}{i.kind === 'month' ? `: ${i.title}` : ''}
										<span class="muted date">{dayText(i.date)}</span>
									</h3>
									{@render pick(p.id, i.key, i.on, `${NAMES[i.kind]}, ${dayText(i.date)}`)}
								</div>
								{#if !i.on}<p class="muted">
										Left out.{i.kind === 'month' ? ' Its rolls go with it.' : ''}
									</p>
								{:else if i.draft}
									{#each i.draft.outcome.cards as c (c.key)}<p class="line">
											{cardText(c.card)}.
										</p>{/each}
									{#each i.draft.outcome.lines as l, n (n)}<p class="line">{l}</p>{/each}
									{#if i.draft.outcome.open.length}
										<Waiting
											draft={i.draft}
											revision={list.seen}
											part={{ sheet: p.id, key: i.key }}
										/>
									{:else}
										<details>
											<summary>Change it</summary>
											<Waiting
												draft={i.draft}
												revision={list.seen}
												part={{ sheet: p.id, key: i.key }}
											/>
										</details>
									{/if}
								{/if}
							</li>
						{/each}
					</ol>
				{/if}
			</section>
		{/each}
	</div>

	<section class="card last">
		{#if list.open.length}<p class="error">Still to answer: {list.open.join('; ')}.</p>{/if}
		{#if typed}<p class="muted">
				You have typed something that is not counted yet. Press “Work it out” beside it first.
			</p>{/if}
		<div class="row">
			<form method="POST" action="?/accept" use:enhance>
				<input type="hidden" name="seen" value={list.seen} />
				<button type="submit" disabled={busy || typed || list.open.length > 0}>
					Accept, and move the clock
				</button>
			</form>
			<form method="POST" action="?/drop" use:enhance>
				<button class="link" type="submit">Drop the list</button>
			</form>
		</div>
	</section>
{:else if data.stale}
	<section class="card">
		<p>{data.stale} since this list was made. Its dice are kept.</p>
		<div class="row">
			<form method="POST" action="?/refresh" use:enhance>
				<button type="submit">Bring it up to date</button>
			</form>
			<form method="POST" action="?/drop" use:enhance>
				<button class="link" type="submit">Drop the list</button>
			</form>
		</div>
	</section>
{/if}

<style>
	section {
		margin-bottom: 1rem;
	}
	/* In sight from wherever on the page it was asked. */
	.refused {
		position: sticky;
		top: 0;
		z-index: 1;
		padding: 0.6rem 0.8rem;
		background: #fff;
		border: 1px solid currentColor;
		border-radius: var(--radius);
	}
	h2 {
		margin: 0 0 0.5rem;
	}
	h3 {
		margin: 0;
		font-size: 1rem;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 0.5rem 1rem;
	}
	.head button {
		white-space: nowrap;
	}
	.date {
		font-weight: 400;
		font-size: 0.9rem;
	}
	.person,
	.dues li {
		border-top: 1px solid var(--rule);
		padding: 0.6rem 0;
	}
	.person:first-of-type,
	.dues li:first-child {
		border-top: 0;
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.person ol {
		margin: 0.25rem 0 0.25rem 1.6rem;
	}
	.person li {
		margin: 0.35rem 0;
	}
	.off {
		opacity: 0.55;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin: 0.35rem 0;
	}
	.row button,
	.row label {
		margin: 0;
	}
	.row.small {
		gap: 0.5rem 1.25rem;
	}
	.row.small label {
		font-weight: 400;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
	}
	.row input[type='date'] {
		width: auto;
	}
	.row .num {
		width: 5.5rem;
	}
	.tick {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		font-weight: 400;
		font-size: 1rem;
	}
	.again {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
	}
	.again input {
		width: 5rem;
		padding: 0.2rem 0.4rem;
	}
	fieldset {
		border: 0;
		padding: 0;
		margin: 0.5rem 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}
	legend {
		font-weight: 600;
		font-size: 0.9rem;
		padding: 0;
		margin-bottom: 0.25rem;
	}
	.day {
		display: inline-flex;
		gap: 0.3rem;
		align-items: center;
		min-width: 3.1rem;
		margin: 0;
		padding: 0.25rem 0.4rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		font-weight: 400;
	}
	.line {
		margin: 0.15rem 0;
		overflow-wrap: anywhere;
	}
	.small {
		font-size: 0.9rem;
	}
	.warn {
		color: var(--warn);
	}
	.unseen {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.log {
		margin-bottom: 1rem;
	}
</style>
