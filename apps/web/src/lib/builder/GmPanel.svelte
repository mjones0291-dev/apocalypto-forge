<script lang="ts">
	/** What only the GM sets. The server ignores these fields in a player's save. */
	import { ATTRIBUTE_ORDER } from '@sw-char/engine';
	import { ATTRIBUTE_NAMES, traitName } from '#lib/format.ts';
	import type { Builder } from './builder.svelte.ts';

	let { b }: { b: Builder } = $props();

	const implants = $derived(
		[...b.rules.all('augmentation')].sort((x, y) => x.name.localeCompare(y.name))
	);
	let id = $state('');
	let choice = $state('');
	let type = $state<'cyber' | 'biotech'>('cyber');
	const takes = $derived(b.rules.get('augmentation', id)?.takes);

	function install() {
		if (!id) return;
		b.doc.augmentations.push({
			id,
			type,
			installed: b.build.advances.length,
			...(takes && choice ? { choice } : {})
		});
		id = choice = '';
	}
	const label = (a: (typeof b.doc.augmentations)[number]) =>
		`${b.rules.name('augmentation', a.id)}${a.choice ? `: ${traitName(a.choice, b.rules)}` : ''}`;
	const number = (text: string) =>
		text === '' ? undefined : Math.max(0, Math.trunc(Number(text)));
</script>

<h3>GM settings</h3>
<div class="fields">
	<div>
		<label for="target">Advances in all</label>
		<input
			id="target"
			type="number"
			min="0"
			max="100"
			value={b.doc.targetAdvances ?? ''}
			onchange={(e) => (b.doc.targetAdvances = number(e.currentTarget.value))}
		/>
	</div>
	<div>
		<label for="set">Advances settled (blank: creation is open too)</label>
		<input
			id="set"
			type="number"
			min="0"
			max="100"
			value={b.doc.setAdvances ?? ''}
			onchange={(e) => (b.doc.setAdvances = number(e.currentTarget.value))}
		/>
	</div>
</div>
<label class="check">
	<input type="checkbox" bind:checked={b.doc.options.veteranSpecializations} />
	Veteran's free specializations (Section 16: 3 for Shooting, 2 for others)
</label>

<h4>Augmentations</h4>
<ul>
	{#each b.doc.augmentations as a, i (i)}
		<li>
			{label(a)}, {a.type},
			{a.installed === undefined ? 'after the last Advance' : `after Advance ${a.installed}`}
			<button
				class="link"
				type="button"
				aria-label="Remove {label(a)}"
				onclick={() => b.doc.augmentations.splice(i, 1)}
			>
				Remove
			</button>
		</li>
	{:else}
		<li class="muted">None. Only the Sixth Republic installs them (Section 8).</li>
	{/each}
</ul>
<div class="add">
	<select aria-label="Implant" bind:value={id} onchange={() => (choice = '')}>
		<option value="">Choose an implant…</option>
		{#each implants as a (a.id)}<option value={a.id}>{a.name} (Strain {a.strain})</option>{/each}
	</select>
	{#if takes === 'attribute' || takes === 'skill'}
		<select aria-label="Trait" bind:value={choice}>
			<option value="" disabled>Which {takes}…</option>
			{#if takes === 'attribute'}
				{#each ATTRIBUTE_ORDER as a (a)}<option value={a}>{ATTRIBUTE_NAMES[a]}</option>{/each}
			{:else}
				{#each b.rules.all('skill') as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
			{/if}
		</select>
	{:else if takes === 'text'}
		<input aria-label="Details" bind:value={choice} maxlength="120" />
	{/if}
	<select aria-label="Kind of implant" bind:value={type}>
		<option value="cyber">Cyber</option>
		<option value="biotech">Biotech</option>
	</select>
	<button class="secondary" type="button" disabled={!id || (!!takes && !choice)} onclick={install}>
		Install now
	</button>
</div>

{#if b.doc.approvals.length}
	<h4>What you have allowed</h4>
	<ul>
		{#each b.doc.approvals as a, i (a.ref)}
			<li>
				{b.rules.name(a.ref.split(':')[0] as 'edge', a.ref.split(':')[1] ?? '')}: {a.reason}
				<button class="link" type="button" onclick={() => b.doc.approvals.splice(i, 1)}>
					Withdraw
				</button>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.fields {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem;
	}
	.check {
		font-weight: 400;
	}
	.add {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.add select,
	.add input {
		width: auto;
	}
	.add button {
		margin: 0;
	}
	h4 {
		margin: 1rem 0 0.25rem;
	}
	ul {
		padding-left: 1.2rem;
	}
</style>
