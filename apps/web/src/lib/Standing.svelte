<script lang="ts">
	import { standing, type PlayState } from '@sw-char/engine';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import type { Condition } from '#lib/server/play.ts';
	import Tracker, { type Change } from '#lib/Tracker.svelte';

	/** How a character stands in play, on its own page. `to` is where changes are sent. */
	let { condition, to, gm }: { condition: Condition; to: string; gm: boolean } = $props();

	let now = $state.raw(untrack(() => condition.state));
	$effect.pre(() => {
		now = condition.state;
	});
	const p = $derived(condition.profile);
	const summary = $derived(
		[
			...(now.wounds ? [`${now.wounds} ${now.wounds === 1 ? 'Wound' : 'Wounds'}`] : []),
			...(now.fatigue ? [`Fatigue ${now.fatigue}`] : []),
			...standing(now, p)
		].join(' · ')
	);

	let problem = $state('');
	let queue = Promise.resolve();
	/** One change after another, each worked out from what the last one left. */
	const change: Change = (work) => {
		queue = queue.then(async () => {
			problem = '';
			try {
				const res = await fetch(to, {
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ patch: work(now) })
				});
				const body = (await res.json().catch(() => null)) as {
					state?: PlayState;
					message?: string;
				} | null;
				if (res.ok && body?.state) now = body.state;
				else problem = body?.message ?? 'That was not saved.';
			} catch {
				problem = 'The server did not answer, so that was not saved.';
			}
		});
	};
</script>

<section class="card">
	<h2>In play</h2>
	{#if condition.inFight}
		<p>
			{#if gm && condition.fight}
				In the fight
				<a href={resolve('/fights/[id]', { id: condition.fight.id })}>{condition.fight.name}</a>,
				which keeps track of this until it ends.
			{:else}
				In a fight now. The GM keeps track of this until it ends.
				<a href={resolve('/fight')}>Follow the fight</a>
			{/if}
		</p>
	{/if}
	<p>{summary || 'Unhurt, with everything loaded.'}</p>
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	<details>
		<summary>Wounds, Bennies, rounds, Wear</summary>
		<Tracker profile={p} state={now} {change} disabled={!condition.canChange} />
	</details>
</section>

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	summary {
		cursor: pointer;
		margin-bottom: 0.75rem;
	}
</style>
