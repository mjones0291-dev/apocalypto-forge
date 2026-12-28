<script lang="ts">
	import OptionList from '#lib/builder/OptionList.svelte';
	import { modChoices } from './choices.ts';
	import type { VehicleSession } from './session.svelte.ts';

	let { s }: { s: VehicleSession } = $props();
	const choices = $derived(modChoices(s.snap, s.rules));
	const blocked = $derived(
		new Set(choices.filter((c) => c.status === 'blocked').map((c) => c.key))
	);
	const drop = (i: number) => s.doc.mods.splice(i, 1);
</script>

<h2>Mods</h2>
{#each s.doc.mods as m, i (i)}
	{@const item = s.rules.get('vehicle-mod', m.id)}
	<div class="taken">
		<div class="head">
			<strong>{item?.name ?? m.id}</strong>
			{#if item?.access === 'gm'}<span class="tag gm">Ask the GM</span>{/if}
			{#if item && !item.takes && item.max !== 1}
				<button
					class="step"
					type="button"
					aria-label="One {item.name} fewer"
					onclick={() => (m.count > 1 ? m.count-- : drop(i))}
				>
					−
				</button>
				<span aria-live="polite">{m.count}</span>
				<button
					class="step"
					type="button"
					aria-label="One {item.name} more"
					disabled={blocked.has(m.id)}
					onclick={() => m.count++}
				>
					+
				</button>
			{/if}
			<button class="link" type="button" aria-label="Remove {item?.name}" onclick={() => drop(i)}>
				Remove
			</button>
		</div>
		{#if item?.takes}
			<input
				aria-label="What the {item.name} is for"
				placeholder="What it is for"
				maxlength="80"
				value={m.text ?? ''}
				oninput={(e) => {
					if (e.currentTarget.value.trim()) m.text = e.currentTarget.value;
					else delete m.text;
				}}
			/>
		{/if}
		{#if item}<p class="muted">{item.summary}</p>{/if}
	</div>
{:else}
	<p class="muted">None yet. Slots left empty are cargo space.</p>
{/each}

<h3>Add a Mod</h3>
<OptionList {choices} label="Mods" onpick={(id) => s.addMod(id)} />
