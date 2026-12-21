<script lang="ts">
	/** Numbers the GM keeps against the rules, each with the reason. */
	import type { Override } from '@sw-char/engine';
	import type { EditSession } from './session.svelte.ts';

	let { b }: { b: EditSession } = $props();

	const STATS: Record<Override['stat'], string> = {
		toughness: 'Toughness',
		parry: 'Parry',
		pace: 'Pace',
		pp: 'Power Points',
		powers: 'Number of powers'
	};
	const IDS = Object.keys(STATS) as Override['stat'][];

	let stat = $state<Override['stat']>('toughness');
	let value = $state<number | null>(null);
	let reason = $state('');

	function add(e: SubmitEvent) {
		e.preventDefault();
		if (value === null || !reason.trim()) return;
		b.doc.overrides = [
			...b.doc.overrides.filter((o) => o.stat !== stat),
			{ stat, value: Math.trunc(value), reason: reason.trim() }
		];
		value = null;
		reason = '';
	}
</script>

<p class="muted">The stat block prints your number, with the rules' own beside it.</p>
<ul>
	{#each b.doc.overrides as o, i (o.stat)}
		<li>
			<strong>{STATS[o.stat]} {o.value}</strong>: {o.reason}
			<button
				class="link"
				type="button"
				aria-label="Remove the {STATS[o.stat]} override"
				onclick={() => b.doc.overrides.splice(i, 1)}
			>
				Remove
			</button>
		</li>
	{:else}
		<li class="muted">None: every number follows from the sheet.</li>
	{/each}
</ul>
<form class="add" onsubmit={add}>
	<select aria-label="Number to override" bind:value={stat}>
		{#each IDS as id (id)}<option value={id}>{STATS[id]}</option>{/each}
	</select>
	<input
		class="num"
		type="number"
		min="0"
		max="200"
		aria-label="Its value"
		placeholder="Value"
		bind:value
	/>
	<input
		class="grow"
		aria-label="Reason"
		placeholder="Why it is kept"
		maxlength="300"
		bind:value={reason}
	/>
	<button class="secondary" type="submit" disabled={value === null || !reason.trim()}>
		Keep this number
	</button>
</form>

<style>
	ul {
		padding-left: 1.2rem;
	}
</style>
