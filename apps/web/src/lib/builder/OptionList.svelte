<script lang="ts" module>
	import type { OptionStatus } from '@sw-char/engine';

	export interface Choice {
		key: string;
		name: string;
		status: OptionStatus;
		reasons?: string[];
		/** A short fact beside the name: a cost, a Rank. */
		meta?: string;
		summary?: string;
		cite?: string;
		group?: string;
	}
</script>

<script lang="ts">
	/** A searchable list of choices. What breaks a rule stays hidden until asked for. */
	let {
		choices,
		onpick,
		label,
		search = true
	}: {
		choices: Choice[];
		onpick: (key: string) => void;
		label: string;
		search?: boolean;
	} = $props();

	const uid = $props.id();
	let query = $state('');
	let group = $state('');
	let showAll = $state(false);

	const groups = $derived([...new Set(choices.map((c) => c.group ?? ''))].filter(Boolean).sort());
	const against = (c: Choice) => c.status === 'blocked' || c.status === 'breaks';
	const hidden = $derived(choices.filter(against).length);
	/** An NPC may take what a player character may not. */
	const open = $derived(choices.some((c) => c.status === 'breaks'));
	const shown = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return choices.filter(
			(c) =>
				(showAll || !against(c)) &&
				(!group || c.group === group) &&
				(!q || c.name.toLowerCase().includes(q) || (c.summary ?? '').toLowerCase().includes(q))
		);
	});
</script>

<div class="tools">
	{#if search}
		<input
			type="search"
			bind:value={query}
			placeholder="Search {label}"
			aria-label="Search {label}"
		/>
	{/if}
	{#if groups.length > 1}
		<select bind:value={group} aria-label="Kind">
			<option value="">All kinds</option>
			{#each groups as g (g)}<option value={g}>{g}</option>{/each}
		</select>
	{/if}
	{#if hidden}
		<label for="{uid}-all" class="check">
			<input id="{uid}-all" type="checkbox" bind:checked={showAll} />
			Show {hidden} that {open ? 'break a rule' : 'are not available'}, with the reason
		</label>
	{/if}
</div>

<ul aria-label={label}>
	{#each shown as c (c.key)}
		<li class={c.status}>
			<button type="button" disabled={c.status === 'blocked'} onclick={() => onpick(c.key)}>
				<span class="head">
					<span class="name">{c.name}</span>
					{#if c.meta}<span class="tag">{c.meta}</span>{/if}
					{#if c.status === 'gm'}<span class="tag gm">Ask the GM</span>{/if}
					{#if c.status === 'breaks'}<span class="tag gm">Breaks a rule</span>{/if}
					{#if c.cite}<span class="cite">{c.cite}</span>{/if}
				</span>
				{#if c.summary}<span class="summary">{c.summary}</span>{/if}
				{#if c.status !== 'ok' && c.reasons?.length}
					<span class="why">{c.reasons.join(' ')}</span>
				{/if}
			</button>
		</li>
	{:else}
		<li class="none muted">Nothing here matches.</li>
	{/each}
</ul>

<style>
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
		align-items: center;
		margin: 0.5rem 0;
	}
	.tools input[type='search'] {
		flex: 1 1 200px;
	}
	.tools select {
		width: auto;
	}
	.check {
		margin: 0;
		font-weight: 400;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		max-height: 26rem;
		overflow-y: auto;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		background: #fff;
	}
	li + li {
		border-top: 1px solid var(--rule);
	}
	li button {
		display: block;
		width: 100%;
		margin: 0;
		padding: 0.5rem 0.7rem;
		background: none;
		color: var(--ink);
		text-align: left;
		font-weight: 400;
		border-radius: 0;
	}
	li button:hover:not(:disabled),
	li button:focus-visible {
		background: var(--paper);
		outline-offset: -2px;
	}
	li button:disabled {
		opacity: 1;
	}
	.blocked .name,
	.blocked .summary {
		color: var(--muted);
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: baseline;
	}
	.name {
		font-weight: 600;
	}
	.cite {
		margin-left: auto;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.summary,
	.why {
		display: block;
		font-size: 0.9rem;
	}
	.why {
		color: var(--warn);
	}
	.blocked .why {
		color: var(--accent);
	}
	.none {
		padding: 0.7rem;
	}
</style>
