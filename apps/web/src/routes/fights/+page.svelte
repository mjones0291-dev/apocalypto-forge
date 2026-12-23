<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const open = $derived(data.fights.filter((f) => f.endedAt === null));
	const past = $derived(data.fights.filter((f) => f.endedAt !== null));
	const pcs = $derived(data.characters.filter((c) => c.pc));
	const others = $derived(data.characters.filter((c) => !c.pc));
	const when = (ms: number) =>
		new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
	let ticked = $state<string[]>([]);
	let counts = $state<Record<string, number>>({});
	let query = $state('');
	const shows = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase());
</script>

<svelte:head><title>Fights · Character Forge</title></svelte:head>

<h1>Fights</h1>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

{#if open.length}
	<section class="card">
		<h2>Going on</h2>
		<ul>
			{#each open as f (f.id)}
				<li>
					<a href={resolve('/fights/[id]', { id: f.id })}>{f.name}</a>
					<span class="muted">since {when(f.createdAt)}</span>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section class="card">
	<h2>New fight</h2>
	{#if data.characters.length}
		<form method="POST" action="?/create">
			<label for="name">Name</label>
			<input
				id="name"
				name="name"
				maxlength="120"
				placeholder="Ambush at the ford{data.groups.length
					? "; or leave it empty to use the group's name"
					: ''}"
				autocomplete="off"
			/>
			{#if data.groups.length}
				<label for="group">A whole group</label>
				<select id="group" name="group">
					<option value="">None</option>
					{#each data.groups as g (g.id)}<option value={g.id}>{g.name} ({g.total})</option>{/each}
				</select>
				<p class="muted fine">
					Player characters come as heroes and the rest as foes. You can change sides, and add
					others, during the fight.
				</p>
			{/if}
			{#if pcs.length}
				<h3>Player characters</h3>
				<div class="ticks">
					{#each pcs as c (c.id)}
						<label>
							<input type="checkbox" name="character" value={c.id} bind:group={ticked} />
							{c.name}
						</label>
					{/each}
				</div>
			{/if}
			{#if others.length}
				<h3>NPCs and monsters</h3>
				{#if others.length > 10}
					<input bind:value={query} placeholder="Find by name" aria-label="Find by name" />
				{/if}
				{#each others as c (c.id)}
					<div class="other" hidden={!shows(c.name) && !ticked.includes(c.id)}>
						<label>
							<input type="checkbox" name="character" value={c.id} bind:group={ticked} />
							{c.name}{c.wildCard ? '' : ' (Extra)'}
						</label>
						{#if ticked.includes(c.id)}
							<input
								class="num"
								type="number"
								name="count:{c.id}"
								min="1"
								max="60"
								value={counts[c.id] ?? 1}
								oninput={(e) => (counts[c.id] = Number(e.currentTarget.value))}
								required
								aria-label="How many: {c.name}"
							/>
							<select name="side:{c.id}" aria-label="Side: {c.name}">
								<option value="foes">Foes</option>
								<option value="heroes">Heroes</option>
								<option value="others">Others</option>
							</select>
							{#if (counts[c.id] ?? 1) === 1}
								<label title="Its Wounds, rounds and the rest stay with it after the fight">
									<input type="checkbox" name="keep:{c.id}" /> Keep what happens
								</label>
							{/if}
						{/if}
					</div>
				{/each}
			{/if}
			<button type="submit">Start the fight</button>
		</form>
	{:else}
		<p class="muted">There is nobody on the roster yet.</p>
	{/if}
</section>

<section class="card">
	<h2>New session</h2>
	<p>
		Everyone's Bennies start again: each character's as on the sheet, and one for you for each
		player character at the table. You have {data.pool} now.
	</p>
	<form
		method="POST"
		action="?/session"
		class="row"
		onsubmit={(e) => {
			if (!confirm('Start a new session? Unspent Bennies are lost.')) e.preventDefault();
		}}
	>
		<label for="pool">Yours</label>
		<input
			class="num"
			id="pool"
			name="pool"
			type="number"
			min="0"
			max="99"
			value={pcs.length}
			required
		/>
		<button class="secondary" type="submit">Start a session</button>
	</form>
</section>

{#if past.length}
	<details>
		<summary>Past fights ({past.length})</summary>
		<ul>
			{#each past as f (f.id)}
				<li>
					<a href={resolve('/fights/[id]', { id: f.id })}>{f.name}</a>
					<span class="muted">{when(f.createdAt)}</span>
				</li>
			{/each}
		</ul>
	</details>
{/if}

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	h3 {
		margin-bottom: 0.25rem;
	}
	.fine {
		font-size: 0.9rem;
		margin: 0.25rem 0 0;
	}
	.ticks,
	.other,
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1.25rem;
		align-items: center;
	}
	.other[hidden] {
		display: none;
	}
	.other {
		padding: 0.2rem 0;
	}
	.ticks label,
	.other label,
	.row label {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		margin: 0;
		font-weight: normal;
	}
	.other select {
		width: auto;
	}
	.num {
		width: 5rem;
	}
	.row button {
		margin: 0;
	}
</style>
