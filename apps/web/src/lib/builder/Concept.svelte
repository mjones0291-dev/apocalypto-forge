<script lang="ts">
	import { cite } from '#lib/format.ts';
	import type { Builder } from './builder.svelte.ts';
	import LevelButtons from './LevelButtons.svelte';

	let { b }: { b: Builder } = $props();

	const backgrounds = $derived(
		[...b.rules.all('background')].sort((x, y) => x.name.localeCompare(y.name))
	);
	const background = $derived(
		b.doc.background ? b.rules.get('background', b.doc.background) : undefined
	);
</script>

<h2>Concept</h2>
<label for="name">Name</label>
<input id="name" maxlength="120" bind:value={b.doc.name} disabled={b.buildLocked} />

{#if b.gm && b.loose}
	<label class="check">
		<input type="checkbox" bind:checked={b.doc.wildCard} />
		Wild Card (otherwise an Extra)
	</label>
{/if}

{#if b.levelFree}
	<h3>Level</h3>
	<LevelButtons
		advances={b.target}
		min={b.build.advances.length}
		campaign={b.doc.kind === 'pc'}
		onset={(n) => b.setLevel(n)}
	/>
{/if}

<label for="background">Background</label>
<select
	id="background"
	value={b.doc.background ?? ''}
	disabled={b.buildLocked}
	onchange={(e) => b.put('background', e.currentTarget.value)}
>
	<option value="">None chosen</option>
	{#each backgrounds as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
</select>
{#if background}
	<div class="about">
		<p>{background.summary} <span class="muted">({cite(background.source)})</span></p>
		{#if background.suggestedSkills.length}
			<p><strong>Likely skills:</strong> {background.suggestedSkills.join('; ')}</p>
		{/if}
		{#if background.suggestedHindrances.length}
			<p>
				<strong>Likely Hindrances:</strong>
				{background.suggestedHindrances.map((h) => b.rules.name('hindrance', h)).join(', ')}
			</p>
		{/if}
		{#if background.kit}<p><strong>Starts with:</strong> {background.kit}</p>{/if}
		<p class="muted">A background grants nothing on the sheet; it suggests.</p>
	</div>
{/if}

<label for="concept">Who they are</label>
<textarea
	id="concept"
	rows="3"
	maxlength="2000"
	value={b.doc.concept ?? ''}
	oninput={(e) => b.put('concept', e.currentTarget.value)}></textarea>

<label for="ties">Ties to the veterans and Radio Hill</label>
<textarea
	id="ties"
	rows="3"
	maxlength="2000"
	value={b.doc.ties ?? ''}
	oninput={(e) => b.put('ties', e.currentTarget.value)}></textarea>

<style>
	.about {
		margin-top: 0.5rem;
		padding: 0.6rem 0.8rem;
		border-left: 3px solid var(--rule);
	}
	.about p {
		margin: 0 0 0.3rem;
	}
</style>
