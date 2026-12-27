<script lang="ts">
	import { ATTRIBUTE_ORDER, type Die } from '@sw-char/engine';
	import { ATTRIBUTE_NAMES } from '#lib/format.ts';
	import LevelButtons from './LevelButtons.svelte';
	import { onTheSheet } from './on-the-sheet.ts';
	import type { SheetBuilder } from './sheet.svelte.ts';
	import TraitFields from './TraitFields.svelte';

	let { b }: { b: SheetBuilder } = $props();

	const monster = $derived(b.doc.kind === 'monster');

	function setBonus(a: (typeof ATTRIBUTE_ORDER)[number], n: number) {
		const next = { ...b.build.attributeBonus };
		if (n) next[a] = n;
		else delete next[a];
		if (Object.keys(next).length) b.build.attributeBonus = next;
		else delete b.build.attributeBonus;
	}
	function setPace(text: string) {
		const n = Math.trunc(Number(text));
		if (text === '' || Number.isNaN(n)) delete b.build.pace;
		else b.build.pace = Math.min(100, Math.max(0, n));
	}
	function setRunning(text: string) {
		if (text) b.build.runningDie = Number(text) as Die;
		else delete b.build.runningDie;
	}
	function setAnimal(on: boolean) {
		if (on) b.build.animal = true;
		else delete b.build.animal;
	}
</script>

<h2>Basics</h2>
<label for="name">Name</label>
<input id="name" maxlength="120" bind:value={b.doc.name} />

<div class="pair">
	<div>
		<label for="kind">Kind</label>
		<select id="kind" bind:value={b.doc.kind}>
			<option value="npc">NPC</option>
			<option value="monster">Monster</option>
		</select>
	</div>
	<div>
		<label for="wild">Wild Card or Extra</label>
		<select
			id="wild"
			value={b.doc.wildCard ? 'wild' : 'extra'}
			onchange={(e) => (b.doc.wildCard = e.currentTarget.value === 'wild')}
		>
			<option value="extra">Extra</option>
			<option value="wild">Wild Card</option>
		</select>
	</div>
</div>

<p class="muted">
	{monster
		? 'A monster is free-form: only the arithmetic is checked.'
		: 'An NPC may break the rules; each break is pointed out.'}
</p>

<h3>Level by Advances</h3>
<LevelButtons advances={b.build.advances} onset={(n) => (b.build.advances = n)} />
<p class="muted">
	{#if monster}
		A note of how far this one stands above its kind. Raise its dice and add its Edges yourself.
	{:else}
		This sets the Rank its Edges are judged by. Raise its dice and add its Edges yourself.
	{/if}
</p>

<h3>Attributes</h3>
<table>
	<tbody>
		{#each ATTRIBUTE_ORDER as a (a)}
			{const extra = $derived(onTheSheet(b.ev, a, b.rules))}
			<tr>
				<th scope="row">{ATTRIBUTE_NAMES[a]}</th>
				<td>
					<TraitFields
						name={ATTRIBUTE_NAMES[a]}
						die={b.build.attributes[a]}
						bonus={b.build.attributeBonus?.[a] ?? 0}
						min={-3}
						ondie={(d) => (b.build.attributes[a] = d)}
						onbonus={(n) => setBonus(a, n)}
					/>
					{#if extra}<strong>{extra}</strong>{/if}
					{#if a === 'smarts'}
						<label class="check">
							<input
								type="checkbox"
								checked={!!b.build.animal}
								onchange={(e) => setAnimal(e.currentTarget.checked)}
							/>
							Animal intelligence, (A)
						</label>
					{/if}
				</td>
			</tr>
		{/each}
	</tbody>
</table>

<div class="pair">
	<div>
		<label for="pace">Pace of its own (blank: {b.rules.setting('basePace', 6)})</label>
		<input
			id="pace"
			type="number"
			min="0"
			max="100"
			value={b.build.pace ?? ''}
			onchange={(e) => setPace(e.currentTarget.value)}
		/>
	</div>
	<div>
		<label for="running">Running die</label>
		<select
			id="running"
			value={String(b.build.runningDie ?? '')}
			onchange={(e) => setRunning(e.currentTarget.value)}
		>
			<option value="">d6</option>
			{#each [4, 8, 10, 12] as d (d)}<option value={String(d)}>d{d}</option>{/each}
		</select>
	</div>
</div>
<p class="muted">Before any Edge or implant: Fleet-Footed adds to these.</p>

<label for="source">Where the profile comes from</label>
<input
	id="source"
	maxlength="120"
	placeholder="SWADE p. 181, or HC p. 131"
	value={b.doc.source ?? ''}
	oninput={(e) => b.put('source', e.currentTarget.value)}
/>
<label for="concept">Who or what it is</label>
<textarea
	id="concept"
	rows="3"
	maxlength="2000"
	value={b.doc.concept ?? ''}
	oninput={(e) => b.put('concept', e.currentTarget.value)}></textarea>
<p class="muted">Players can read this if you show them the character.</p>

<style>
	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 0 1rem;
	}
	th {
		width: 7rem;
	}
</style>
