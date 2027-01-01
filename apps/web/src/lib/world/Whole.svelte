<script lang="ts">
	/** An entry as the GM has it, with what players see of each part beside it. */
	import { resolve } from '$app/paths';
	import Lines from '#lib/calendar/Lines.svelte';
	import type { LogLine } from '#lib/server/log.ts';
	import type { Entry, Link, Person } from '#lib/server/world.ts';
	import { KIND_NAMES, LINKS } from '#lib/world.ts';

	interface Brief {
		id: string;
		name: string;
		shared: boolean;
	}
	interface Props {
		entry: Entry;
		/** It has a community sheet. */
		sheet: boolean;
		log: LogLine[];
		/** All that lies in it, however far down, and how many of them only the GM sees. */
		inside: { all: number; hidden: number };
		parent: Brief | undefined;
		within: Brief[];
		links: (Link & { other: Brief })[];
		people: Person[];
		others: { id: string; name: string; kind: Entry['kind'] }[];
		roster: { id: string; name: string; pc: boolean }[];
	}
	let { entry, sheet, log, inside, parent, within, links, people, others, roster }: Props =
		$props();

	const places = $derived(others.filter((o) => o.kind === 'place'));
	const organizations = $derived(others.filter((o) => o.kind === 'organization'));
	const pcs = $derived(roster.filter((r) => r.pc));
	const npcs = $derived(roster.filter((r) => !r.pc));
	let adding = $state('');
	const addingPc = $derived(pcs.some((p) => p.id === adding));
</script>

{#snippet to(e: Brief)}
	<a href={resolve('/world/[id]', { id: e.id })}>{e.name}</a>
{/snippet}
{#snippet toggle(shared: boolean, what: string)}
	<input type="hidden" name="on" value={shared ? 'no' : 'yes'} />
	<button class="link" type="submit" aria-label="{shared ? 'Hide' : 'Share'} {what}">
		{shared ? 'Hide' : 'Share'}
	</button>
{/snippet}
{#snippet options(list: { id: string; name: string }[], label: string)}
	{#if list.length}
		<optgroup {label}>
			{#each list as o (o.id)}<option value={o.id}>{o.name}</option>{/each}
		</optgroup>
	{/if}
{/snippet}

<div class="title">
	<div>
		<h1>{entry.name}</h1>
		<p class="muted">
			{entry.type || KIND_NAMES[entry.kind]}{#if parent}, part of {@render to(parent)}{/if}
			{#if entry.shared}<span class="tag open">Players see it</span>
			{:else}<span class="tag gm">Only you see it</span>{/if}
		</p>
	</div>
	<div class="actions">
		<form method="POST" action="?/share">
			<input type="hidden" name="on" value={entry.shared ? 'no' : 'yes'} />
			<button class="secondary" type="submit">
				{entry.shared ? 'Hide from players' : 'Share with players'}
			</button>
		</form>
		{#if inside.all}
			<a class="button secondary" href="{resolve('/world/share')}?in={entry.id}">
				Share with all in it
			</a>
		{/if}
		<a class="button" href={resolve('/world/[id]/edit', { id: entry.id })}>Edit</a>
	</div>
</div>
<p class="muted small">
	{#if entry.shared}Players see the name, type and description, and what is marked shared below.
	{:else}If you share it, players see the name, type and description, and what is marked shared
		below.{/if}
	They never see your notes.
	<a href="{resolve('/world/[id]', { id: entry.id })}?as=player">See as a player</a>
</p>
{#if inside.all}
	<p class="muted small">
		{inside.hidden
			? `Players do not see ${inside.hidden} of the ${inside.all} that lie in it.`
			: `Players see all ${inside.all} that lie in it.`}
	</p>
{/if}

{#if entry.kind === 'place'}
	<p>
		<a href={resolve('/world/[id]/community', { id: entry.id })}>
			{sheet ? 'Community sheet' : 'Start a community sheet'}
		</a>
	</p>
{/if}

{#if entry.description || entry.facts.length}
	<section class="card">
		{#if entry.description}<p class="pre">{entry.description}</p>{/if}
		{#if entry.facts.length}
			<dl>
				{#each entry.facts as f, i (i)}
					<div>
						<dt>
							{f.label}{#if f.shared}
								<span class="tag open">Shared</span>{/if}
						</dt>
						<dd>{f.value}</dd>
					</div>
				{/each}
			</dl>
		{/if}
	</section>
{/if}

{#if entry.gmNotes}
	<section class="card gm-only">
		<h2>Your notes <span class="tag gm">Never shared</span></h2>
		<p class="pre">{entry.gmNotes}</p>
	</section>
{/if}

<section class="card">
	<h2>Connections</h2>
	{#if within.length}
		<p>
			Includes {#each within as w, i (w.id)}{i ? ', ' : ''}{@render to(w)}{/each}.
		</p>
	{/if}
	{#each links as l (`${l.from} ${l.to} ${l.kind}`)}
		<div class="line">
			<span>
				{l.words}
				{@render to(l.other)}{#if l.note}<span class="muted">&nbsp;({l.note})</span>{/if}
				{#if l.shared}<span class="tag open">Shared</span>{/if}
				{#if l.shared && !l.other.shared}
					<span class="muted small">Players see this once {l.other.name} is shared too.</span>
				{/if}
			</span>
			<span class="acts">
				<form method="POST" action="?/shareLink">
					{@render ends(l)}{@render toggle(l.shared, `the link to ${l.other.name}`)}
				</form>
				<form method="POST" action="?/unlink">
					{@render ends(l)}
					<button class="link" type="submit" aria-label="Remove the link to {l.other.name}">
						Remove
					</button>
				</form>
			</span>
		</div>
	{/each}
	{#if others.length}
		<form method="POST" action="?/link" class="row">
			<select name="kind" aria-label="How they stand to each other">
				{#each Object.entries(LINKS) as [kind, words] (kind)}
					<option value={kind}>{words[0]}</option>
				{/each}
			</select>
			<select name="to" aria-label="Which place or organization">
				{@render options(places, 'Places')}
				{@render options(organizations, 'Organizations')}
			</select>
			<input
				name="note"
				aria-label="Note for yourself"
				placeholder="Note for yourself"
				maxlength="300"
			/>
			<button class="secondary" type="submit">Link</button>
		</form>
		<p class="muted small">
			Players also see what an entry is part of, where they see both. To keep that to yourself, use
			a “Part of” link instead.
		</p>
	{:else}
		<p class="muted">There is nothing else to link it to yet.</p>
	{/if}
</section>

{#snippet ends(l: Link)}
	<input type="hidden" name="from" value={l.from} />
	<input type="hidden" name="to" value={l.to} />
	<input type="hidden" name="kind" value={l.kind} />
{/snippet}

<section class="card">
	<h2>People</h2>
	{#each people as p (p.id)}
		<div class="line">
			<form method="POST" action="?/person" class="row grow">
				<input type="hidden" name="character" value={p.id} />
				<a href={resolve('/characters/[id]', { id: p.id })}>{p.name}</a>
				{#if p.pc}<input type="hidden" name="count" value="1" />
				{:else}
					<input
						class="num"
						name="count"
						type="number"
						min="1"
						max="999"
						required
						value={p.count}
						aria-label="How many: {p.name}"
					/>
				{/if}
				<input
					name="role"
					value={p.role}
					maxlength="120"
					placeholder="Role"
					aria-label="Role: {p.name}"
				/>
				<button class="link" type="submit" aria-label="Save {p.name}">Save</button>
			</form>
			<span class="acts">
				{#if p.shared}<span class="tag open">Shared</span>{/if}
				<form method="POST" action="?/sharePerson">
					<input type="hidden" name="character" value={p.id} />
					{@render toggle(p.shared, p.name)}
				</form>
				<form method="POST" action="?/person">
					<input type="hidden" name="character" value={p.id} />
					<input type="hidden" name="count" value="0" />
					<button class="link" type="submit" aria-label="Take {p.name} out">Take out</button>
				</form>
			</span>
		</div>
	{:else}
		<p class="muted">Nobody yet.</p>
	{/each}
	{#if roster.length}
		<form method="POST" action="?/person" class="row">
			<select name="character" aria-label="Character" required bind:value={adding}>
				<option value="" disabled>Add a character</option>
				{@render options(npcs, 'NPCs and monsters')}
				{@render options(pcs, 'Player characters')}
			</select>
			{#if addingPc}<input type="hidden" name="count" value="1" />
			{:else}
				<input
					class="num"
					name="count"
					type="number"
					min="1"
					max="999"
					required
					value="1"
					aria-label="How many to add"
				/>
			{/if}
			<input name="role" maxlength="120" placeholder="Role" aria-label="Role" />
			<button class="secondary" type="submit">Add</button>
		</form>
	{/if}
	<p class="muted small">
		Sharing somebody here tells players the name, number and role, not the sheet. A player's own
		character is named to the others only while it is shared with the party.
	</p>

	{#if people.length}
		<details>
			<summary>Make a group or a fight of them</summary>
			<form method="POST">
				{#each people as p (p.id)}
					<div class="row">
						<label class="tick">
							<input type="checkbox" name="who" value={p.id} checked />
							{p.name}
						</label>
						{#if p.pc}<input type="hidden" name="count:{p.id}" value="1" />
						{:else}
							<input
								class="num"
								name="count:{p.id}"
								type="number"
								min="1"
								max="999"
								required
								value={p.count}
								aria-label="How many come: {p.name}"
							/>
						{/if}
					</div>
				{/each}
				<div class="row">
					<button class="secondary" type="submit" formaction="?/group">Make a group</button>
					<button class="secondary" type="submit" formaction="?/fight">Start a fight</button>
				</div>
				<p class="muted small">
					A fight takes at most 60 of one sheet and 150 in all. Player characters are the heroes and
					the rest foes; you can change sides in the fight.
				</p>
			</form>
		</details>
	{/if}
</section>

<Lines lines={log} about="entry:{entry.id}" />

<form
	method="POST"
	action="?/remove"
	onsubmit={(e) => {
		if (!confirm(`Remove ${entry.name}? You can bring it back from the World page.`))
			e.preventDefault();
	}}
>
	<button class="secondary" type="submit">Remove</button>
</form>

<style>
	h1 {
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
		margin-top: 0.25rem;
	}
	.actions,
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
		align-items: center;
	}
	.actions button,
	.actions .button,
	.row button {
		margin: 0;
	}
	.small {
		font-size: 0.9rem;
	}
	.pre {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		margin-top: 0;
	}
	.gm-only {
		border-left: 4px solid var(--warn);
	}
	dl {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 2rem;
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
	.line {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 0.25rem 1rem;
		border-top: 1px solid var(--rule);
		padding: 0.5rem 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-top: 0.75rem;
	}
	.line .row {
		margin: 0;
	}
	.grow {
		flex: 1 1 20rem;
	}
	.row select {
		width: auto;
		max-width: 100%;
	}
	.row input:not(.num, [type='checkbox']) {
		flex: 1 1 9rem;
		width: auto;
	}
	.row .num {
		width: 5rem;
	}
	.tick {
		margin: 0;
		font-weight: normal;
	}
</style>
