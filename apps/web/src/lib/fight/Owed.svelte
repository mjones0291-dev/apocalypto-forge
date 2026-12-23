<script lang="ts">
	import {
		activeMods,
		CheckAsk,
		checkMods,
		fighterKey,
		formatTrait,
		held,
		isAttribute,
		owedText,
		plusses,
		signed,
		TRAIT_FOR,
		traitNameOf,
		type Combatant,
		type Fight,
		type Plus,
		type RollInput,
		type TypedRoll
	} from '@sw-char/engine';
	import Dice from './Dice.svelte';
	import Mods from './Mods.svelte';

	/** A roll that something done to it calls for: to stay up, to keep hold, to live. */
	let {
		f,
		c,
		nth,
		ask,
		busy
	}: { f: Fight; c: Combatant; nth: number; ask: (what: RollInput) => void; busy: boolean } =
		$props();

	const owed = $derived(c.owes[nth]!);
	const x = $derived(f.fighters[fighterKey(c)]!);
	const trait = $derived(TRAIT_FOR[owed.roll]!);
	const things = $derived(held(x, c));
	let chosen = $state('');
	const gear = $derived(owed.gear ?? (things.find((a) => a.gear === chosen) ?? things[0])?.gear);

	let flip = $state<string[]>([]);
	let extra = $state<Plus[]>([]);
	let byHand = $state(false);
	let typed = $state<TypedRoll>({});

	const what = $derived({
		type: 'check' as const,
		who: [c.id],
		as: owed.roll,
		owed: nth,
		...(owed.roll === 'grip' && gear ? { gear } : {})
	});
	const mods = $derived(checkMods(f, c, CheckAsk.parse(what), trait));
	const die = $derived(isAttribute(trait) ? x.attributes[trait] : x.skills[trait]?.die);
</script>

<section class="card owed" aria-label="{c.name} has a roll to make">
	<h3>{c.name}: {owedText(owed)}</h3>
	{#if owed.roll === 'grip' && !owed.gear}
		<label class="field">
			What was in it
			<select value={gear} onchange={(e) => (chosen = e.currentTarget.value)}>
				{#each things as a (a.key)}<option value={a.gear}>{a.name}</option>{/each}
			</select>
		</label>
	{/if}
	<Mods {mods} bind:flip bind:extra />
	<div class="buttons">
		<label class="tick"><input type="checkbox" bind:checked={byHand} /> Type the dice</label>
		{#if byHand}
			<Dice
				label={traitNameOf(x, trait)}
				dice={[formatTrait(die ?? { die: 4 })]}
				wild={c.profile.wildCard}
				bind:typed
			/>
		{/if}
		<button
			type="button"
			disabled={busy || (owed.roll === 'grip' && !gear)}
			onclick={() =>
				ask(
					$state.snapshot({
						...what,
						flip,
						extra,
						...(byHand ? { typed: [typed] } : {})
					}) as RollInput
				)}
		>
			Roll {traitNameOf(x, trait)}
			{signed(plusses(activeMods(mods, flip, extra)))} against {owed.tn ?? 4}
		</button>
		<button
			type="button"
			class="link"
			disabled={busy}
			onclick={() => ask({ type: 'forgo', id: c.id, owed: nth })}
		>
			No roll needed
		</button>
	</div>
</section>

<style>
	.owed {
		margin-bottom: 1rem;
		border-left: 4px solid var(--warn);
		scroll-margin-top: 10.5rem;
	}
	.owed > :global(* + *) {
		margin-top: 0.6rem;
	}
	h3 {
		margin: 0;
		font-size: 1.05rem;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.75rem;
		align-items: center;
	}
	.tick {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
		margin: 0;
		font-weight: 400;
	}
	.tick input,
	select {
		width: auto;
		max-width: 100%;
	}
</style>
