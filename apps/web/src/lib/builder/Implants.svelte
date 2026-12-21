<script lang="ts">
	/** Section 8's augmentations, which only the GM installs. */
	import { ATTRIBUTE_ORDER } from '@sw-char/engine';
	import { ATTRIBUTE_NAMES, traitName } from '#lib/format.ts';
	import type { EditSession } from './session.svelte.ts';

	let { b }: { b: EditSession } = $props();

	const implants = $derived(
		[...b.rules.all('augmentation')].sort((x, y) => x.name.localeCompare(y.name))
	);
	/** A character built from Advances records when each went in; a finished sheet cannot. */
	const advances = $derived(
		b.doc.build.mode === 'ledger' ? b.doc.build.advances.length : undefined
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
			...(advances !== undefined ? { installed: advances } : {}),
			...(takes && choice ? { choice } : {})
		});
		id = choice = '';
	}
	const label = (a: (typeof b.doc.augmentations)[number]) =>
		`${b.rules.name('augmentation', a.id)}${a.choice ? `: ${traitName(a.choice, b.rules)}` : ''}`;
</script>

<ul>
	{#each b.doc.augmentations as a, i (i)}
		<li>
			{label(a)}, {a.type}{#if advances !== undefined},
				{a.installed === undefined ? 'after the last Advance' : `after Advance ${a.installed}`}{/if}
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

<style>
	ul {
		padding-left: 1.2rem;
	}
</style>
