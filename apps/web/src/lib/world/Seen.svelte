<script lang="ts">
	/** An entry as players have it. It is given only what they may know. */
	import { resolve } from '$app/paths';
	import type { SeenEntry } from '#lib/server/world.ts';
	import { KIND_NAMES } from '#lib/world.ts';

	/** `sheet`: its community sheet is shared too. */
	let { seen, preview, sheet }: { seen: SeenEntry; preview: boolean; sheet: boolean } = $props();
	const as = $derived(preview ? '?as=player' : '');
</script>

{#snippet to(e: { id: string; name: string })}
	<a href="{resolve('/world/[id]', { id: e.id })}{as}">{e.name}</a>
{/snippet}

<h1>{seen.name}</h1>
<p class="muted">
	{seen.type || KIND_NAMES[seen.kind]}{#if seen.parent}, part of {@render to(seen.parent)}{/if}
</p>

{#if sheet}
	<p>
		<a href="{resolve('/world/[id]/community', { id: seen.id })}{as}">Community sheet</a>
	</p>
{/if}

{#if seen.description || seen.facts.length}
	<section class="card">
		{#if seen.description}<p class="pre">{seen.description}</p>{/if}
		{#if seen.facts.length}
			<dl>
				{#each seen.facts as f, i (i)}
					<div>
						<dt>{f.label}</dt>
						<dd>{f.value}</dd>
					</div>
				{/each}
			</dl>
		{/if}
	</section>
{/if}

{#if seen.within.length || seen.links.length}
	<section class="card">
		<h2>Connections</h2>
		<ul>
			{#each seen.links as l, i (i)}<li>{l.words} {@render to(l)}</li>{/each}
			{#each seen.within as w (w.id)}<li>Includes {@render to(w)}</li>{/each}
		</ul>
	</section>
{/if}

{#if seen.people.length}
	<section class="card">
		<h2>People</h2>
		<ul>
			{#each seen.people as p, i (i)}
				<li>
					{#if p.sheet}<a href={resolve('/characters/[id]', { id: p.sheet })}>{p.name}</a>
					{:else}<strong>{p.name}</strong>{/if}{p.count > 1 ? ` × ${p.count}` : ''}{p.role
						? `, ${p.role}`
						: ''}
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	h1 {
		margin-bottom: 0;
	}
	h1 + p {
		margin-top: 0.25rem;
	}
	h2 {
		margin-top: 0;
	}
	section {
		margin-bottom: 1rem;
	}
	.pre {
		white-space: pre-wrap;
		margin-top: 0;
	}
	ul {
		margin: 0;
		padding-left: 1.25rem;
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
</style>
