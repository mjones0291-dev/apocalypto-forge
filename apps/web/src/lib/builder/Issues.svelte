<script lang="ts">
	import type { Issue } from '@sw-char/engine';

	/** `ongo`, when given, makes each issue that names a place a link to it. */
	let { issues, ongo }: { issues: Issue[]; ongo?: (issue: Issue) => void } = $props();

	const LABELS = {
		error: 'Problem',
		approval: 'Ask the GM',
		warning: 'Check',
		info: 'Note'
	} as const;
	const ORDER = ['error', 'approval', 'warning', 'info'];
	const sorted = $derived(
		[...issues].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity))
	);
</script>

<ul>
	{#each sorted as i, n (n)}
		<li class={i.severity}>
			<strong>{LABELS[i.severity]}</strong>
			{i.message}
			{#if i.at && i.at !== 'sheet'}
				{#if ongo}
					<button class="link" type="button" onclick={() => ongo(i)}>{i.at}</button>
				{:else}
					<span class="muted">({i.at})</span>
				{/if}
			{/if}
		</li>
	{/each}
</ul>

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		padding: 0.35rem 0 0.35rem 0.6rem;
		border-left: 3px solid var(--rule);
		margin-bottom: 0.35rem;
		font-size: 0.92rem;
	}
	.error {
		color: inherit;
		font-weight: 400;
		border-color: var(--accent);
	}
	.approval {
		border-color: var(--warn);
	}
	.warning {
		border-color: #c9a24a;
	}
	.error strong {
		color: var(--accent);
	}
	.approval strong,
	.warning strong {
		color: var(--warn);
	}
	button {
		font-size: inherit;
	}
</style>
