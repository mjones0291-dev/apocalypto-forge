<script lang="ts">
	import type { TypedRoll } from '@sw-char/engine';

	/** Dice rolled at the table: what each came to, Aces added in. One left empty is rolled. */
	let {
		label,
		dice,
		wild,
		typed = $bindable({})
	}: { label: string; dice: string[]; wild: boolean; typed: TypedRoll } = $props();
</script>

<fieldset>
	<legend>{label}</legend>
	{#each dice as d, i (i)}
		<label>
			{d}
			<input
				type="number"
				min="1"
				max="500"
				value={typed.dice?.[i] ?? null}
				oninput={(e) => {
					const n = e.currentTarget.valueAsNumber;
					const list = dice.map((_, k) => typed.dice?.[k] ?? null);
					list[i] = Number.isInteger(n) ? n : null;
					typed = { ...typed, dice: list };
				}}
			/>
		</label>
	{/each}
	{#if wild}
		<label>
			Wild Die
			<input
				type="number"
				min="1"
				max="500"
				value={typed.wild ?? null}
				oninput={(e) => {
					const n = e.currentTarget.valueAsNumber;
					typed = { ...typed, wild: Number.isInteger(n) ? n : null };
				}}
			/>
		</label>
	{/if}
</fieldset>

<style>
	fieldset {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.75rem;
		margin: 0;
		padding: 0.25rem 0.6rem 0.5rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
	}
	legend {
		font-size: 0.85rem;
	}
	label {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
		margin: 0;
		font-weight: 400;
	}
	input {
		width: 4.5rem;
		padding: 0.25rem 0.4rem;
	}
</style>
