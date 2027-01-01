<script lang="ts">
	/** Undo the last thing done to the calendar, or do again the last thing undone. */
	import { resolve } from '$app/paths';
	import type { Done } from '#lib/server/history.ts';

	interface Props {
		hand: { undo?: Done; redo?: Done; stuck?: Done };
		/** Added to the address, so that the same month is shown again. */
		query?: string;
	}
	let { hand, query = '' }: Props = $props();
	const notes = $derived([
		...new Set([hand.undo?.note, hand.redo?.note].filter((n) => n !== undefined))
	]);
</script>

<div class="bar">
	{#if hand.undo}
		<form method="POST" action="?/undo{query}">
			<input type="hidden" name="id" value={hand.undo.id} />
			<button class="secondary" type="submit">Undo</button>
			<span>{hand.undo.what}</span>
		</form>
	{/if}
	{#if hand.stuck}
		<span class="note">
			“{hand.stuck.what}” cannot be undone as things are. <strong>{hand.stuck.why}.</strong>
		</span>
	{/if}
	{#if hand.redo}
		<form method="POST" action="?/redo{query}">
			<input type="hidden" name="id" value={hand.redo.id} />
			<button class="secondary" type="submit">Do again</button>
			<span>{hand.redo.what}</span>
		</form>
	{/if}
	<a href={resolve('/calendar/history')}>All that has been done</a>
	{#each notes as n (n)}<span class="muted note">{n}.</span>{/each}
</div>

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.5rem;
		align-items: center;
		margin-bottom: 1rem;
		font-size: 0.9rem;
	}
	.note {
		flex-basis: 100%;
	}
	form {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	button {
		margin: 0;
		padding: 0.3rem 0.8rem;
		white-space: nowrap;
	}
</style>
