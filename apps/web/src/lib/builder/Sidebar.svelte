<script lang="ts">
	import {
		ATTRIBUTE_ORDER,
		formatToughness,
		formatTrait,
		paceUnder,
		RANK_NAMES,
		type Issue
	} from '@sw-char/engine';
	import { ATTRIBUTE_NAMES } from '#lib/format.ts';
	import type { Builder } from './builder.svelte.ts';
	import Issues from './Issues.svelte';

	let { b }: { b: Builder } = $props();

	const d = $derived(b.ev.derived);
	const isOpen = (i: Issue) => i.code.startsWith('open-');
	/** What breaks a rule: an NPC may, so there it is only a warning. */
	const issues = $derived(
		b.ev.issues.filter((i) =>
			b.loose
				? i.severity === 'warning' && !isOpen(i)
				: i.severity === 'error' || i.severity === 'approval'
		)
	);
	const notes = $derived(
		b.ev.issues.filter((i) => isOpen(i) || (i.severity === 'warning' && !b.loose))
	);
	const skills = $derived(
		d.skills
			.map((s) => ({ ...s, name: b.rules.name('skill', s.id) }))
			.sort((x, y) => x.name.localeCompare(y.name))
	);
</script>

<h2>{b.doc.name || 'Unnamed'}</h2>
<p class="rank">
	{RANK_NAMES[d.rank]}, {d.advances}{b.target > d.advances ? ` of ${b.target}` : ''}
	{(b.target || d.advances) === 1 ? 'Advance' : 'Advances'}
</p>

<dl class="traits">
	{#each ATTRIBUTE_ORDER as a (a)}
		<div>
			<dt>{ATTRIBUTE_NAMES[a]}</dt>
			<dd>{formatTrait(d.attributes[a])}</dd>
		</div>
	{/each}
</dl>
<dl class="traits">
	<div>
		<dt>Pace</dt>
		<dd>{paceUnder(d.pace, b.ev.burden)}</dd>
	</div>
	<div>
		<dt>Load</dt>
		<dd class={{ problem: b.ev.burden.level !== 'light' }}>
			{b.ev.burden.carried}/{b.ev.burden.limit}
		</dd>
	</div>
	<div>
		<dt>Parry</dt>
		<dd>{d.parry}{d.parryWithShield ? ` (${d.parryWithShield})` : ''}</dd>
	</div>
	<div>
		<dt>Tough.</dt>
		<dd>{formatToughness(d)}</dd>
	</div>
	{#if d.arcane}
		<div>
			<dt>PP</dt>
			<dd>{d.arcane.powerPoints}</dd>
		</div>
		<div>
			<dt>Powers</dt>
			<dd>{d.arcane.powers.length}/{d.arcane.powersAllowed}</dd>
		</div>
	{/if}
	{#if d.strain.total}
		<div>
			<dt>Strain</dt>
			<dd>{d.strain.total}/{d.strain.limit}</dd>
		</div>
	{/if}
</dl>
<p class="skills">
	{#each skills as s, i (s.id)}{i ? ', ' : ''}{s.name}
		<strong>{formatTrait(s.trait)}</strong>{/each}
</p>

{#if issues.length}
	<h3>{b.loose ? 'Rule breaks an NPC may keep' : 'To settle'}</h3>
	<Issues {issues} ongo={(i) => b.goTo(i)} />
{:else}
	<p class="good">No rule problems.</p>
{/if}
{#if notes.length}
	<h3>Still open</h3>
	<Issues issues={notes} ongo={(i) => b.goTo(i)} />
{/if}

<style>
	dd.problem {
		color: var(--accent);
	}
	h2 {
		margin: 0;
		overflow-wrap: anywhere;
	}
	h3 {
		margin: 1rem 0 0.4rem;
		font-size: 1rem;
	}
	.rank {
		margin: 0 0 0.6rem;
		color: var(--muted);
	}
	.traits {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 0.3rem;
		margin: 0 0 0.6rem;
		text-align: center;
	}
	.traits div {
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		background: #fff;
		padding: 0.2rem 0;
	}
	dt {
		font-size: 0.72rem;
		color: var(--muted);
	}
	dd {
		margin: 0;
		font-weight: 700;
	}
	.skills {
		font-size: 0.9rem;
	}
	.good {
		color: var(--ok);
		font-weight: 600;
	}
</style>
