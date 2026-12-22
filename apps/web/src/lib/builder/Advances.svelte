<script lang="ts">
	import { tick } from 'svelte';
	import { rankForAdvances, RANK_NAMES } from '@sw-char/engine';
	import { describeAdvance } from '#lib/format.ts';
	import AdvanceEditor from './AdvanceEditor.svelte';
	import type { Builder } from './builder.svelte.ts';
	import LevelButtons from './LevelButtons.svelte';

	let { b }: { b: Builder } = $props();

	const taken = $derived(b.build.advances.length);
	const rows = $derived(
		Array.from({ length: Math.max(taken, b.target) }, (_, i) => {
			const n = i + 1;
			const adv = b.snap.build.mode === 'ledger' ? b.snap.build.advances[i] : undefined;
			const before = b.steps[n]?.state;
			return {
				n,
				rank: rankForAdvances(n),
				newRank: n === 1 || rankForAdvances(n) !== rankForAdvances(n - 1),
				text: adv && before ? describeAdvance(adv, before, b.rules) : undefined,
				/** Only the next open Advance can be taken: requirements are judged in order. */
				next: n === taken + 1,
				locked: b.advanceLocked(n),
				problems: b.ev.issues.filter(
					(x) =>
						x.at === `Advance ${n}` &&
						(x.severity === 'error' ||
							x.severity === 'approval' ||
							(b.loose && x.severity === 'warning' && !x.code.startsWith('open-')))
				),
				openPowers:
					adv && 'edge' in adv && b.steps[n]
						? b.steps[n].powerSlots({
								id: adv.edge,
								...(adv.choice ? { choice: adv.choice } : {})
							}) - (adv.powers?.length ?? 0)
						: 0
			};
		})
	);
	const open = $derived(Math.max(0, b.target - taken));

	let list: HTMLOListElement | undefined = $state();
	/** One more Advance than the level asked for, opened to be chosen. */
	async function addOne() {
		b.setLevel(b.target + 1);
		await goToNext();
	}
	/** Open the next choice and bring it into view, past the settled ones. */
	async function goToNext() {
		b.slot = taken + 1;
		await tick();
		list?.querySelector('.editing')?.scrollIntoView({ block: 'center' });
	}
</script>

<h2>Advances</h2>
<p>
	<strong>
		{#if !b.target}None yet: a Novice fresh from creation.
		{:else}{taken} of {b.target} taken{open ? `, ${open} open` : ''}.{/if}
	</strong>
	{#if !b.gm && b.doc.setAdvances}
		The first {b.doc.setAdvances} are set{b.buildLocked ? '' : '; the rest are yours'}.
	{:else if b.veteran && !b.creationLocked}
		They start as Section 16 has them. Change any of them, or creation, within the rules.
	{/if}
	{#if b.build.note}<span class="muted">{b.build.note}</span>{/if}
</p>

{#if b.levelFree}
	<LevelButtons
		advances={b.target}
		min={taken}
		campaign={b.doc.kind === 'pc'}
		onset={(n) => b.setLevel(n)}
	/>
	{#if taken}
		<p class="muted small">To go below {taken}, take some of the Advances here back first.</p>
	{/if}
{/if}
{#if open && taken > 4 && !b.buildLocked}
	<button type="button" onclick={goToNext}>Choose Advance {taken + 1}</button>
{/if}

<ol bind:this={list}>
	{#each rows as r (r.n)}
		{#if r.newRank}<li class="rank">{RANK_NAMES[r.rank]}</li>{/if}
		<li class={['slot', { open: !r.text, editing: b.slot === r.n }]}>
			<div class="row">
				<span class="n">{r.n}</span>
				<span class="what">
					{#if r.text}{r.text}{:else}<span class="muted">Open</span>{/if}
					{#if r.openPowers > 0}
						<span class="tag open">{r.openPowers} power{r.openPowers === 1 ? '' : 's'} open</span>
					{/if}
					{#each r.problems as p, i (i)}
						<span class={['problem', { gm: p.severity === 'approval' }]}>{p.message}</span>
					{/each}
				</span>
				<span class="do">
					{#if r.locked && !(r.openPowers > 0 && !b.buildLocked) && !(b.slot === r.n)}
						<span class="muted small">Set</span>
					{:else if r.text || r.next}
						{#if r.text && !r.locked && r.n > 1 && !b.advanceLocked(r.n - 1)}
							<button
								class="link small"
								type="button"
								aria-label="Move Advance {r.n} earlier"
								onclick={() => b.moveUp(r.n)}
							>
								Move up
							</button>
						{/if}
						<button
							class={r.text ? 'secondary' : ''}
							type="button"
							aria-expanded={b.slot === r.n}
							onclick={() => (b.slot = b.slot === r.n ? null : r.n)}
						>
							{b.slot === r.n ? 'Close' : r.text ? 'Change' : 'Choose'}
						</button>
					{/if}
				</span>
			</div>
			{#if b.slot === r.n && (r.text || r.next) && b.steps[r.n]}
				{#key r.n}<AdvanceEditor {b} n={r.n} />{/key}
			{/if}
		</li>
	{/each}
</ol>
{#if b.levelFree && !open && taken < 100}
	<button class="secondary" type="button" onclick={addOne}>
		{taken ? 'Add another Advance' : 'Add an Advance'}
	</button>
{/if}

<style>
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.rank {
		font-family: Georgia, serif;
		font-weight: 700;
		margin: 0.9rem 0 0.3rem;
	}
	.slot {
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		background: #fff;
		padding: 0.45rem 0.7rem;
		margin-bottom: 0.35rem;
	}
	.slot.open {
		background: transparent;
		border-style: dashed;
	}
	.slot.editing {
		border: 1px solid var(--accent);
		background: var(--card);
	}
	.row {
		display: flex;
		gap: 0.75rem;
		align-items: center;
	}
	.n {
		width: 1.6rem;
		text-align: right;
		color: var(--muted);
	}
	.what {
		flex: 1;
	}
	.do {
		display: flex;
		gap: 0.75rem;
		align-items: center;
	}
	.do button:not(.link) {
		margin: 0;
		padding: 0.25rem 0.7rem;
	}
	.small {
		font-size: 0.88rem;
	}
	.problem {
		display: block;
		font-size: 0.88rem;
		color: var(--accent);
	}
	.problem.gm {
		color: var(--warn);
	}
</style>
