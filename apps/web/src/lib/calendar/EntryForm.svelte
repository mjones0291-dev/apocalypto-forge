<script lang="ts">
	/** A log entry to write or change. */
	import { enhance } from '$app/forms';
	import type { listSubjects } from '#lib/server/log-form.ts';

	interface Props {
		entry: {
			date: string;
			time?: string;
			title: string;
			text: string;
			gmNotes: string;
			shared: boolean;
			revision?: number;
		};
		/** What it is about to begin with, as "entry:abc". */
		about: { ref: string; name: string }[];
		subjects: ReturnType<typeof listSubjects>;
		/** Its title is a fight's name, which players have never been given. */
		fromFight?: boolean;
		message: string;
		/** The form's action, where the page has more than one. */
		action?: string;
	}
	let { entry, about, subjects, fromFight = false, message, action }: Props = $props();

	// The form is the GM's to change from here on; what the page was opened with only starts it off.
	// svelte-ignore state_referenced_locally
	let chosen = $state([...about]);
	const left = $derived(
		subjects
			.map((g) => ({ ...g, all: g.all.filter((s) => !chosen.some((c) => c.ref === s.ref)) }))
			.filter((g) => g.all.length)
	);
	let adding = $state('');
	function add() {
		const s = subjects.flatMap((g) => g.all).find((x) => x.ref === adding);
		if (s) chosen.push(s);
		adding = '';
	}
</script>

<!-- Sent in the background, so that a refusal does not lose what was typed. -->
<form method="POST" {action} use:enhance>
	{#if entry.revision !== undefined}
		<input type="hidden" name="revision" value={entry.revision} />
	{/if}
	<div class="pair">
		<div>
			<label for="date">Date</label>
			<input
				id="date"
				name="date"
				type="date"
				min="1900-01-01"
				max="2199-12-31"
				required
				value={entry.date}
			/>
		</div>
		<div>
			<label for="time">Time, if it matters</label>
			<input id="time" name="time" type="time" value={entry.time ?? ''} />
		</div>
	</div>
	<label for="title">Title</label>
	<input
		id="title"
		name="title"
		maxlength="160"
		required
		value={entry.title}
		autocomplete="off"
		aria-describedby={fromFight ? 'title-hint' : undefined}
	/>
	{#if fromFight}
		<p class="muted small" id="title-hint">
			This is the fight's name, which players have not been given. Change it if it says too much.
		</p>
	{/if}

	<label for="text">What happened</label>
	<textarea id="text" name="text" rows="7" maxlength="20000" value={entry.text}></textarea>
	<label class="tick">
		<input type="checkbox" name="shared" value="yes" checked={entry.shared} />
		<span>
			Share it with players. They see the date, title, these words, and the names of what it is
			about where they can already see those. They see it once the clock reaches it, while the
			calendar is open to them.
		</span>
	</label>

	<label for="gmNotes">Your notes</label>
	<p class="muted small" id="notes-hint">Players never see these.</p>
	<textarea
		id="gmNotes"
		name="gmNotes"
		rows="5"
		maxlength="60000"
		aria-describedby="notes-hint"
		value={entry.gmNotes}></textarea>

	<fieldset>
		<legend>What it is about</legend>
		{#if chosen.length}
			<ul>
				{#each chosen as c, i (c.ref)}
					<li>
						<input type="hidden" name="about" value={c.ref} />
						{c.name}
						<button
							class="link"
							type="button"
							aria-label="Take out {c.name}"
							onclick={() => chosen.splice(i, 1)}
						>
							Take out
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		{#if left.length}
			<select bind:value={adding} onchange={add} aria-label="Add what it is about">
				<option value="">Add a character, place, organization or fight</option>
				{#each left as g (g.label)}
					<optgroup label={g.label}>
						{#each g.all as s (s.ref)}<option value={s.ref}>{s.name}</option>{/each}
					</optgroup>
				{/each}
			</select>
		{/if}
	</fieldset>

	{#if message}<p class="error" role="alert">{message}</p>{/if}
	<button type="submit">Save</button>
</form>

<style>
	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
		gap: 0 1rem;
	}
	.small {
		font-size: 0.9rem;
		margin: 0.25rem 0;
	}
	.tick {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		font-weight: normal;
	}
	fieldset {
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		margin: 1rem 0 0;
	}
	legend {
		font-weight: 600;
		font-size: 0.9rem;
	}
	ul {
		margin: 0 0 0.5rem;
		padding-left: 1.25rem;
	}
</style>
