<script lang="ts">
	import { fighterKey, remindersAt, type Combatant, type Fight } from '@sw-char/engine';

	/** Edges, Hindrances and abilities that matter now and that the app leaves to the GM. */
	type When = Parameters<typeof remindersAt>[1];
	let { f, who }: { f: Fight; who: { c: Combatant; at: When[] }[] } = $props();

	const list = $derived(
		who.flatMap(({ c, at }) => {
			const x = f.fighters[fighterKey(c)];
			const traits = x ? at.flatMap((a) => remindersAt(x, a)) : [];
			return traits
				.filter((t, i) => traits.indexOf(t) === i)
				.map((t) => ({ key: `${c.id}:${t.id}:${t.name}`, who: c.name, t }));
		})
	);
	const shown = $derived(list.filter((x, i) => list.findIndex((y) => y.key === x.key) === i));
</script>

{#if shown.length}
	<details>
		<summary>
			Bear in mind <span class="muted">{shown.map((x) => x.t.name).join(', ')}</span>
		</summary>
		<ul>
			{#each shown as { key, who: name, t } (key)}
				<li><strong>{name}, {t.name}.</strong> {t.summary ?? ''}</li>
			{/each}
		</ul>
	</details>
{/if}

<style>
	details {
		margin: 0;
	}
	summary {
		cursor: pointer;
	}
	ul {
		margin: 0.25rem 0 0;
		padding-left: 1.25rem;
	}
</style>
