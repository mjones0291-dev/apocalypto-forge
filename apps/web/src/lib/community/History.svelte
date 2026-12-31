<script lang="ts">
	/** What has happened, the newest month first and in the order it came. */
	import type { SeenCommunity } from '#lib/server/communities.ts';

	interface Props {
		history: SeenCommunity['history'];
		/** The GM's own notes, by place in the history. */
		asides?: Record<number, string>;
	}
	let { history, asides = {} }: Props = $props();

	type Told = SeenCommunity['history'][number] & { at: number };
	const months = $derived.by(() => {
		const out: { title: string; at: number; steps: Told[] }[] = [];
		history.forEach((h, at) => {
			if (h.month) out.push({ title: h.title, at, steps: [] });
			else {
				if (!out.length) out.push({ title: 'Before the first month', at: -1, steps: [] });
				out.at(-1)!.steps.push({ ...h, at });
			}
		});
		return out.reverse();
	});
</script>

{#if history.length}
	<section class="card">
		<h2>What has happened</h2>
		{#each months as m, i (m.at)}
			<details open={i === 0}>
				<summary>{m.title}</summary>
				{#each m.steps as s (s.at)}
					<div class="step">
						<strong>{s.title}</strong>
						{#each s.lines as l, j (j)}<p>{l}</p>{/each}
						{#if s.note}<p class="note">{s.note}</p>{/if}
						{#if asides[s.at]}<p class="aside">
								<span class="tag gm">Only you see this</span>
								{asides[s.at]}
							</p>{/if}
					</div>
				{:else}
					<p class="muted">Nothing yet.</p>
				{/each}
			</details>
		{/each}
	</section>
{/if}

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
		font-size: 1.1rem;
	}
	summary {
		cursor: pointer;
		font-weight: 600;
		padding: 0.25rem 0;
	}
	.step {
		border-top: 1px solid var(--rule);
		padding: 0.4rem 0;
	}
	.step p {
		margin: 0.15rem 0 0;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
	.note {
		font-style: italic;
	}
</style>
