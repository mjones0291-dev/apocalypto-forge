<script lang="ts">
	/** A Trait's die and what it has past the die: d12 and +2. */
	import type { Die } from '@sw-char/engine';

	let {
		name,
		die,
		bonus,
		min = 0,
		ondie,
		onbonus
	}: {
		name: string;
		die: Die;
		bonus: number;
		min?: number;
		ondie: (die: Die) => void;
		onbonus: (bonus: number) => void;
	} = $props();

	const DICE = [4, 6, 8, 10, 12] as const;
	const MAX = 40;
	const read = (text: string) => Math.trunc(Number(text)) || 0;
</script>

<span class="trait">
	<select
		aria-label="{name}: die"
		value={String(die)}
		onchange={(e) => ondie(Number(e.currentTarget.value) as Die)}
	>
		{#each DICE as d (d)}<option value={String(d)}>d{d}</option>{/each}
	</select>
	<span aria-hidden="true">+</span>
	<input
		type="number"
		{min}
		max={MAX}
		aria-label="{name}: bonus"
		value={bonus}
		onchange={(e) => {
			const n = Math.min(MAX, Math.max(min, read(e.currentTarget.value)));
			e.currentTarget.value = String(n);
			onbonus(n);
		}}
	/>
</span>

<style>
	.trait {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
	}
	select {
		width: 5rem;
		padding: 0.25rem 0.4rem;
	}
	input {
		width: 4rem;
		padding: 0.25rem 0.4rem;
	}
</style>
