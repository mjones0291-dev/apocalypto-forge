<script lang="ts">
	import { resolve } from '$app/paths';
	import Rich from '#lib/Rich.svelte';
	import Roll20Copy from '#lib/Roll20Copy.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const total = $derived(data.members.reduce((n, m) => n + m.count, 0));
	const party = $derived(data.members.filter((m) => m.pc));
	const shared = $derived(party.filter((m) => m.shared).length);
	let ticked = $state<string[]>([]);
	const allTicked = $derived(ticked.length === data.pcs.length);
	let copied = $state('');
	async function copy() {
		const text = data.members
			.map((m) => (m.count > 1 ? `${m.count} × ${m.text}` : m.text))
			.join('\n\n');
		try {
			await navigator.clipboard.writeText(`${data.group.name}\n\n${text}`);
			copied = 'Copied.';
		} catch {
			copied = 'The browser would not copy; select the text instead.';
		}
	}
</script>

<svelte:head><title>{data.group.name} · Character Forge</title></svelte:head>

<p><a href={resolve('/groups')}>All groups</a></p>
<h1>{data.group.name}</h1>
{#if data.group.notes}<p class="pre">{data.group.notes}</p>{/if}
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

<section class="card">
	<div class="head">
		<h2>Who is in it ({total})</h2>
		{#if data.members.length}
			<span class="muted" role="status">{copied}</span>
			<button class="secondary" type="button" onclick={copy}>Copy every stat block</button>
			<Roll20Copy
				from={resolve('/groups/[id]/roll20', { id: data.group.id })}
				what={data.group.name}
			/>
		{/if}
	</div>
	{#if party.length}
		<h3>Share the player characters</h3>
		<p class="muted">
			<strong>{shared} of {party.length} shared.</strong> Every player can open a shared sheet, but
			not its ties or notes. A player can stop sharing their own at any time.
			{#if party.length < data.members.length}NPCs and monsters are not shared from here.{/if}
		</p>
		<div class="row">
			{#if shared < party.length}
				<form method="POST" action="?/share">
					<input type="hidden" name="share" value="yes" />
					<button class="secondary" type="submit">Share them all with the players</button>
				</form>
			{/if}
			{#if shared}
				<form
					method="POST"
					action="?/share"
					onsubmit={(e) => {
						if (!confirm('Stop sharing these characters, those their players shared too?'))
							e.preventDefault();
					}}
				>
					<input type="hidden" name="share" value="no" />
					<button class="link" type="submit">Stop sharing them</button>
				</form>
			{/if}
		</div>
	{/if}
	{#each data.members as m (m.id)}
		<div class="member">
			{#if m.pc}
				<span>
					<a href={resolve('/characters/[id]', { id: m.id })}>{m.name}</a>
					{#if m.shared}<span class="tag">shared</span>{/if}
				</span>
			{:else}
				<form method="POST" action="?/member" class="row">
					<input type="hidden" name="character" value={m.id} />
					<input
						class="num"
						name="count"
						type="number"
						min="0"
						max="999"
						required
						value={m.count}
						aria-label="How many: {m.name}"
					/>
					<button class="link" type="submit" aria-label="Set how many: {m.name}">Set</button>
					<a href={resolve('/characters/[id]', { id: m.id })}>{m.name}</a>
					{#if m.shared}<span class="tag">shown to players</span>{/if}
				</form>
			{/if}
			<form method="POST" action="?/member">
				<input type="hidden" name="character" value={m.id} />
				<input type="hidden" name="count" value="0" />
				<button class="link" type="submit" aria-label="Take {m.name} out">Take out</button>
			</form>
			<p class="block"><Rich text={m.block} /></p>
		</div>
	{:else}
		<p class="muted">Nobody yet.</p>
	{/each}

	{#if data.pcs.length}
		<h3>Add player characters</h3>
		<form method="POST" action="?/party">
			<div class="ticks">
				{#each data.pcs as p (p.id)}
					<label>
						<input type="checkbox" name="character" value={p.id} bind:group={ticked} />
						{p.name}
					</label>
				{/each}
			</div>
			<div class="row">
				<button class="secondary" type="submit" disabled={!ticked.length}>Add the ticked</button>
				{#if data.pcs.length > 1}
					<button
						class="link"
						type="button"
						onclick={() => (ticked = allTicked ? [] : data.pcs.map((p) => p.id))}
					>
						{allTicked ? 'Untick all' : 'Tick all'}
					</button>
				{/if}
			</div>
		</form>
	{/if}

	{#if data.others.length}
		<h3>Add NPCs and monsters</h3>
		<form method="POST" action="?/member" class="row">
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
			<select name="character" aria-label="NPC or monster">
				{#each data.others as o (o.id)}<option value={o.id}>{o.name}</option>{/each}
			</select>
			<button class="secondary" type="submit">Add</button>
		</form>
	{:else}
		<p class="muted">
			There are no other NPCs or monsters on the roster. Add more from the
			<a href={resolve('/bestiary')}>bestiary</a>.
		</p>
	{/if}
</section>

<details>
	<summary>Rename, notes, delete</summary>
	<form method="POST" action="?/update">
		<label for="name">Name</label>
		<input id="name" name="name" maxlength="120" required value={data.group.name} />
		<label for="notes">Notes</label>
		<textarea id="notes" name="notes" rows="4" maxlength="5000" value={data.group.notes}></textarea>
		<button type="submit">Save</button>
	</form>
	<form
		method="POST"
		action="?/remove"
		onsubmit={(e) => {
			if (!confirm(`Delete the group ${data.group.name}? Its members stay on the roster.`))
				e.preventDefault();
		}}
	>
		<button class="secondary" type="submit">Delete the group</button>
	</form>
</details>

<style>
	h2 {
		margin: 0;
	}
	section {
		margin-bottom: 1rem;
	}
	.pre {
		white-space: pre-wrap;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		align-items: center;
	}
	.head h2 {
		flex: 1;
	}
	.head :global(button),
	.row button {
		margin: 0;
	}
	.member {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.25rem 1rem;
		border-top: 1px solid var(--rule);
		margin-top: 0.75rem;
		padding-top: 0.75rem;
	}
	.member .block {
		flex-basis: 100%;
		margin: 0;
	}
	.member a {
		font-weight: 600;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}
	.row select {
		width: auto;
		max-width: 100%;
	}
	.num {
		width: 5rem;
	}
	.ticks {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1.25rem;
		margin-bottom: 0.5rem;
	}
	.ticks label {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		margin: 0;
		font-weight: normal;
	}
	.ticks input {
		width: auto;
		margin: 0;
	}
</style>
