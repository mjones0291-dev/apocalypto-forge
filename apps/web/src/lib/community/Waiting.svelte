<script lang="ts">
	/** A roll that waits for the GM: its questions, modifiers and dice, and what it comes to. */
	import { cardText, EVENTS } from '@sw-char/engine';
	import { enhance } from '$app/forms';
	import type { CommunityView } from '#lib/server/communities.ts';

	interface Props {
		draft: NonNullable<CommunityView['draft']>;
		/** It changes with every change, so that what was typed is not typed again. */
		revision: number | string;
		/** Something new came of accepting it, so it has to be looked at again. */
		look?: boolean;
		message?: string;
		/** One of many in the list of what falls due, which is accepted as a whole. */
		part?: { sheet: string; key: string };
	}
	let { draft, revision, look = false, message = '', part }: Props = $props();
	const uid = $derived(part ? `${part.sheet}-${part.key}-` : '');
	const o = $derived(draft.outcome);
	const event = $derived(o.cards.find((c) => c.key === 'event'));

	let busy = $state(false);
	/** A choice made while the last was on its way. */
	let more = false;
	let form: HTMLFormElement;
	let work: HTMLButtonElement;

	/** A choice shows at once what it comes to; what is typed waits for a button. */
	function chosen(e: Event) {
		const t = e.target;
		if (!(t instanceof HTMLInputElement) || !['radio', 'checkbox'].includes(t.type)) return;
		if (busy) more = true;
		else form.requestSubmit(work);
	}
</script>

<section class={['waiting', !part && 'card', part && 'part']}>
	{#if !part}<h2>{o.title} <span class="tag gm">Not accepted yet</span></h2>{/if}
	{#if event && EVENTS[event.card]}<p class="muted">{EVENTS[event.card]!.gist}</p>{/if}
	<form
		bind:this={form}
		method="POST"
		action={part ? '?/due' : '?/amend'}
		onchange={chosen}
		use:enhance={() => {
			busy = true;
			return async ({ update }) => {
				await update({ reset: false });
				busy = false;
				if (more) {
					more = false;
					form?.requestSubmit(work);
				}
			};
		}}
	>
		{#if part}
			<input type="hidden" name="sheet" value={part.sheet} />
			<input type="hidden" name="key" value={part.key} />
		{:else}<input type="hidden" name="revision" value={revision} />{/if}

		<div class="outcome" role="status">
			{#each o.lines as l, i (i)}<p>{l}</p>{/each}
			{#if o.open.length}<p class="error">Still to answer: {o.open.join('; ')}.</p>
			{:else if look}<p class="error">
					That brought something new. Look it over, then accept it.
				</p>{/if}
		</div>
		{#if message}<p class="error" role="alert">{message}</p>{/if}

		{#each o.questions as q (q.key)}
			{#if q.kind === 'one'}
				<fieldset>
					<legend>{q.label}</legend>
					{#if q.hint}<p class="muted small">{q.hint}</p>{/if}
					{#each q.options as x (x.id)}
						<label class="tick">
							<input type="radio" name="q:{q.key}" value={x.id} checked={q.value === x.id} />
							<span>{x.label}</span>
						</label>
					{/each}
				</fieldset>
			{:else if q.kind === 'tick'}
				<label class="tick">
					<input type="checkbox" name="q:{q.key}" checked={q.value} />
					<span>{q.label}</span>
				</label>
			{:else}
				<label for="{uid}q:{q.key}">{q.label}</label>
				{#if q.hint}<p class="muted small">{q.hint}</p>{/if}
				{#if q.kind === 'number'}
					<input
						class="num"
						id="{uid}q:{q.key}"
						name="q:{q.key}"
						type="number"
						min={q.min}
						max={q.max}
						step={q.step ?? 1}
						required
						value={q.value}
					/>
				{:else}
					<input
						id="{uid}q:{q.key}"
						name="q:{q.key}"
						maxlength="200"
						value={q.value}
						autocomplete="off"
					/>
				{/if}
			{/if}
		{/each}

		{#if o.mods.length}
			<fieldset>
				<legend>Modifiers</legend>
				{#each o.mods as m (m.id)}
					<label class="tick">
						<input type="checkbox" name="m:{m.id}" checked={m.on} />
						<span>{m.value < 0 ? `−${-m.value}` : `+${m.value}`} {m.label}</span>
					</label>
				{/each}
			</fieldset>
		{/if}
		{#if o.roll}
			<div class="row">
				<label for="{uid}other">Another modifier</label>
				<input
					class="num"
					id="{uid}other"
					name="other"
					type="number"
					min="-20"
					max="20"
					value={draft.other?.value || ''}
				/>
				<input
					name="reason"
					maxlength="80"
					aria-label="Why"
					placeholder={draft.kind === 'council' ? 'Why, such as Support' : 'Why'}
					value={draft.other?.reason ?? ''}
				/>
			</div>
		{/if}

		{#key revision}
			{#each o.cards as c (c.key)}
				<div class="row">
					<span>{c.label}: <strong>{cardText(c.card)}</strong></span>
					<input
						class="type"
						name="c:{c.key}"
						placeholder="Or type the card"
						aria-label="{c.label}: type another"
						autocomplete="off"
					/>
				</div>
			{/each}
			{#each o.dice as d (d.key)}
				<div class="row">
					<span>
						{d.label}:
						<strong>{d.faces.join(d.aces ? ' + ' : ', ')}</strong>
						<span class="muted">{d.aces ? '' : `(d${d.sides})`}{d.typed ? ' typed' : ''}</span>
					</span>
					{#each { length: d.aces ? 1 : d.faces.length }, i (i)}
						<input
							class="num"
							name="d:{d.key}:{i}"
							inputmode="numeric"
							placeholder={d.aces ? 'Total' : `d${d.sides}`}
							aria-label="{d.label}: type {d.aces ? 'the total' : `die ${i + 1}`}"
							autocomplete="off"
						/>
					{/each}
				</div>
			{/each}
			{#if o.benny}
				<div class="row">
					<label for="{uid}benny">Roll again with a Benny from</label>
					<input class="type" id="{uid}benny" name="benny" maxlength="60" autocomplete="off" />
					<button class="secondary" type="submit" name="spend" value="yes" disabled={busy}>
						Roll again
					</button>
				</div>
				<p class="muted small">
					The better roll stands. Take the Benny off that character's sheet.
				</p>
			{/if}
		{/key}

		{#if !part}
			<label for="note">Note for everyone who sees the sheet</label>
			<textarea id="note" name="note" rows="2" maxlength="2000"></textarea>
			<label for="gmNote">Note for yourself</label>
			<textarea id="gmNote" name="gmNote" rows="1" maxlength="2000"></textarea>
		{/if}

		<div class="row">
			<!-- First, so that Enter works it out and never accepts it. -->
			<button bind:this={work} class="secondary" type="submit" disabled={busy}>Work it out</button>
			{#if !part}
				<button type="submit" formaction="?/accept" disabled={busy}>Accept</button>
				<button class="link" type="submit" formaction="?/drop" formnovalidate disabled={busy}>
					Drop it
				</button>
			{/if}
		</div>
	</form>
</section>

<style>
	section {
		margin-bottom: 1rem;
		border-left: 4px solid var(--warn);
	}
	.part {
		border: 0;
		margin: 0;
	}
	h2 {
		margin-top: 0;
	}
	fieldset {
		border: 0;
		padding: 0;
		margin: 0.75rem 0;
	}
	legend {
		font-weight: 600;
		font-size: 0.9rem;
		padding: 0;
	}
	.tick {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		font-weight: 400;
		font-size: 1rem;
		margin: 0.25rem 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-top: 0.5rem;
	}
	.row label,
	.row button {
		margin: 0;
	}
	.row input {
		flex: 1 1 9rem;
		width: auto;
	}
	.row .num,
	.num {
		flex: 0 0 auto;
		width: 6rem;
	}
	.row .type {
		flex: 0 1 12rem;
	}
	.small {
		font-size: 0.9rem;
		margin: 0.25rem 0;
	}
	.outcome {
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		background: #fff;
		padding: 0.6rem 0.8rem;
		margin: 0.75rem 0 1rem;
	}
	.outcome p {
		margin: 0.15rem 0;
		overflow-wrap: anywhere;
	}
</style>
