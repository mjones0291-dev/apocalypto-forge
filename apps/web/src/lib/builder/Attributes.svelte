<script lang="ts">
	import { ATTRIBUTE_ORDER, creationBudget, stepsAboveD4, type Die } from '@sw-char/engine';
	import { ATTRIBUTE_NAMES } from '#lib/format.ts';
	import type { Builder } from './builder.svelte.ts';

	let { b }: { b: Builder } = $props();

	const c = $derived(b.build.creation);
	const used = $derived(ATTRIBUTE_ORDER.reduce((n, a) => n + stepsAboveD4(c.attributes[a]), 0));
	const budget = $derived(creationBudget(c, b.rules));
	const allowed = $derived(budget.attributes);
	const change = (a: (typeof ATTRIBUTE_ORDER)[number], by: 2 | -2) =>
		(b.build.creation.attributes[a] = (c.attributes[a] + by) as Die);
</script>

<h2>Attributes at creation</h2>
<p>
	<strong class={{ over: used > allowed }}>{used} of {allowed} points used.</strong>
	Each starts at d4; a point raises it one die type.
	{#if c.hindrancePoints.attributes}
		<span class="muted">{c.hindrancePoints.attributes} from Hindrance points.</span>
	{/if}
	{#if budget.because.attributes.length}
		<span class="muted">{budget.because.attributes.join(' and ')} lowers what you start with.</span>
	{/if}
</p>
<table>
	<tbody>
		{#each ATTRIBUTE_ORDER as a (a)}
			<tr>
				<th scope="row">{ATTRIBUTE_NAMES[a]}</th>
				<td class="die">d{c.attributes[a]}</td>
				<td>
					<button
						class="step"
						type="button"
						aria-label="Lower {ATTRIBUTE_NAMES[a]}"
						disabled={b.creationLocked || c.attributes[a] === 4}
						onclick={() => change(a, -2)}
					>
						−
					</button>
					<button
						class="step"
						type="button"
						aria-label="Raise {ATTRIBUTE_NAMES[a]}"
						disabled={b.creationLocked || c.attributes[a] === 12 || (used >= allowed && !b.loose)}
						onclick={() => change(a, 2)}
					>
						+
					</button>
				</td>
				<td class="muted">{b.rules.get('attribute', a)?.summary ?? ''}</td>
			</tr>
		{/each}
	</tbody>
</table>
<p class="muted">
	Hindrance points can buy more: set them under Hindrances. Advances raise attributes later, once
	per Rank.
</p>

<style>
	.over {
		color: var(--accent);
	}
	.die {
		font-weight: 700;
		width: 4rem;
	}
	td:nth-child(3) {
		white-space: nowrap;
	}
</style>
