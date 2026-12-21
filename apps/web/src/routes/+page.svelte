<script lang="ts">
	import { resolve } from '$app/paths';
	import { STATUS_NAMES } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const gm = $derived(data.user?.role === 'gm');
	const groups = $derived(
		[
			{
				title: 'Player characters',
				list: data.characters.filter((c) => c.kind === 'pc')
			},
			{ title: 'NPCs and monsters', list: data.characters.filter((c) => c.kind !== 'pc') }
		].filter((g, i) => i === 0 || g.list.length)
	);
	const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' });
	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
</script>

<svelte:head><title>Roster · Character Forge</title></svelte:head>

<h1>Roster</h1>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

{#each groups as g (g.title)}
	<section class="card">
		<h2>{g.title}</h2>
		{#if g.list.length === 0}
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
						{#each g.list as c (c.id)}
							<tr>
								<td><a href={resolve('/characters/[id]', { id: c.id })}>{c.name}</a></td>
								<td>{c.ownerId === data.user?.id && !gm ? 'You' : c.ownerName}</td>
								<td>
									{c.rank}, {plural(c.advances, 'Advance')}
									{#if c.openAdvances}<span class="tag open">{c.openAdvances} open</span>{/if}
								</td>
								<td>
									{STATUS_NAMES[c.status]}
									{#if c.kind === 'pc' && c.errors}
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
{/each}

<div class="columns">
	<section class="card">
		<h2>Add a veteran</h2>
		<p class="muted">
			Loads the character as Section 16 and The Veterans v2.1 have them, with the open Advances
			ready to choose.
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
		<p class="muted">Section 5's sequence: creation, then 18 Advances, Legendary Rank.</p>
		<form method="POST" action="?/create">
			<label for="name">Name</label>
			<input id="name" name="name" maxlength="120" required autocomplete="off" />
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
</style>
