<script lang="ts">
	import { resolve } from '$app/paths';
	import { CAMPAIGN_LEVEL, kindName, LEVELS, STATUS_NAMES } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const gm = $derived(data.user?.role === 'gm');
	const pcs = $derived(data.characters.filter((c) => c.kind === 'pc'));
	const others = $derived(data.characters.filter((c) => c.kind !== 'pc'));
	/** Those the NPCs and monsters can be sorted by; a group of only PCs is not one. */
	const theirGroups = $derived(
		data.groups.filter((g) => others.some((c) => g.members.includes(c.id)))
	);
	const groupsOf = (id: string) => data.groups.filter((g) => g.members.includes(id));
	/** A group's id, "none" for those in no group, or "" for all. */
	let group = $state('');
	let query = $state('');
	const shown = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return others.filter((c) => {
			const mine = groupsOf(c.id);
			const inGroup =
				!group || (group === 'none' ? !mine.length : mine.some((g) => g.id === group));
			return inGroup && (!q || c.name.toLowerCase().includes(q));
		});
	});
	const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' });
	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
</script>

<svelte:head><title>Roster · Character Forge</title></svelte:head>

<h1>Roster</h1>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

<section class="card">
	<h2>Player characters</h2>
	{#if pcs.length === 0}
		<p class="muted">None yet. Add a veteran or start a new character below.</p>
	{:else}
		<div class="scroll">
			<table>
				<thead>
					<tr>
						<th>Name</th><th>Player</th><th>Rank</th><th>Status</th><th>Changed</th>
					</tr>
				</thead>
				<tbody>
					{#each pcs as c (c.id)}
						<tr>
							<td>
								<a href={resolve('/characters/[id]', { id: c.id })}>{c.name}</a>
								{@render seen(c)}
							</td>
							<td>{c.ownerId === data.user?.id && !gm ? 'You' : c.ownerName}</td>
							<td>
								{c.rank}, {plural(c.advances, 'Advance')}
								{#if c.openAdvances}<span class="tag open">{c.openAdvances} open</span>{/if}
							</td>
							<td>
								{STATUS_NAMES[c.status]}
								{#if c.errors}
									<span class="tag bad">{plural(c.errors, 'rule problem')}</span>
								{/if}
								{#if c.approvals}
									<span class="tag gm">{plural(c.approvals, 'GM decision')}</span>
								{/if}
							</td>
							<td class="muted">{date(c.updatedAt)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

{#if gm || others.length}
	<section class="card">
		<h2>NPCs and monsters</h2>
		{#if others.length}
			<div class="filters">
				<input
					type="search"
					bind:value={query}
					placeholder="Search by name"
					aria-label="Search NPCs and monsters"
				/>
				{#if theirGroups.length}
					<select bind:value={group} aria-label="Group">
						<option value="">Every group</option>
						{#each theirGroups as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
						<option value="none">In no group</option>
					</select>
				{/if}
			</div>
			<div class="scroll">
				<table>
					<thead>
						<tr>
							<th>Name</th><th>Kind</th><th>Pace</th><th>Parry</th><th>Toughness</th>
							{#if gm}<th>Groups</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each shown as c (c.id)}
							<tr>
								<td>
									<a href={resolve('/characters/[id]', { id: c.id })}>{c.name}</a>
									{@render seen(c)}
								</td>
								<td>{kindName(c)}{c.advances ? `, ${plural(c.advances, 'Advance')}` : ''}</td>
								<td>{c.pace}</td>
								<td>{c.parry}</td>
								<td>{c.toughness}</td>
								{#if gm}
									<td>
										{#each groupsOf(c.id) as g, i (g.id)}{i ? ', ' : ''}<a
												href={resolve('/groups/[id]', { id: g.id })}
											>
												{g.name}
											</a>{/each}
									</td>
								{/if}
							</tr>
						{:else}
							<tr><td colspan="6" class="muted">Nothing here matches.</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<p class="muted">None yet.</p>
		{/if}
		{#if gm}
			<p>
				Add one from the <a href={resolve('/bestiary')}>bestiary</a>, build one there from nothing,
				or <a href={resolve('/generate')}>generate</a> one, or a whole
				<a href={resolve('/generate/squad')}>squad</a>.
			</p>
		{/if}
	</section>
{/if}

<div class="columns">
	<section class="card">
		<h2>Add a veteran</h2>
		<p class="muted">
			Loads the character as built on Roll20, with any rules errors corrected. That is a starting
			point: the player can change any of it, within the rules, until the GM approves the character.
		</p>
		<form method="POST" action="?/veteran">
			<label for="veteran">Veteran</label>
			<select id="veteran" name="veteran">
				{#each data.veterans as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
			</select>
			{#if gm}{@render ownerSelect('veteran-owner')}{/if}
			<button type="submit">Add veteran</button>
		</form>
	</section>
	<section class="card">
		<h2>New character</h2>
		<p class="muted">
			Section 5's sequence: creation, then as many Advances as you like. The level can change while
			you build. Or <a href={resolve('/generate')}>generate one</a> at random and go from there.
		</p>
		<form method="POST" action="?/create">
			<label for="name">Name</label>
			<input id="name" name="name" maxlength="120" required autocomplete="off" />
			<label for="level">Level</label>
			<select id="level" name="advances">
				{#each LEVELS as l (l.advances)}
					<option value={l.advances}>{l.name}, {l.advances} Advances</option>
				{/each}
				<option value={CAMPAIGN_LEVEL}>
					Legendary, {CAMPAIGN_LEVEL} Advances (as the campaign's veterans)
				</option>
			</select>
			{#if gm}{@render ownerSelect('new-owner')}{/if}
			<button type="submit">Start building</button>
		</form>
	</section>
</div>

{#if data.removed.length}
	<details>
		<summary>Removed characters ({data.removed.length})</summary>
		<ul>
			{#each data.removed as r (r.id)}
				<li>
					{r.name} <span class="muted">removed {date(r.at)}</span>
					<form method="POST" action="?/unremove" class="inline">
						<input type="hidden" name="id" value={r.id} />
						<button class="link" type="submit">Bring back</button>
					</form>
				</li>
			{/each}
		</ul>
	</details>
{/if}

{#snippet seen(c: (typeof data.characters)[number])}
	{#if c.visibility === 'party' && (gm || c.ownerId === data.user?.id)}
		<span class="tag">{c.ownerRole === 'gm' ? 'shown to players' : 'shared'}</span>
	{/if}
{/snippet}

{#snippet ownerSelect(id: string)}
	<label for={id}>For</label>
	<select {id} name="owner">
		{#each data.players as p (p.id)}
			<option value={p.id} selected={p.id === data.user?.id}>{p.name}</option>
		{/each}
	</select>
{/snippet}

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	.columns {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 1rem;
	}
	.scroll {
		overflow-x: auto;
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}
	.filters input {
		flex: 1 1 200px;
		width: auto;
	}
	.filters select {
		width: auto;
	}
</style>
