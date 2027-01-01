<script lang="ts">
	/** Log entries in full. Players' entries have only what they may know. */
	import { timeText } from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import type { LogEntry, LogLink, SeenLogEntry } from '#lib/server/log.ts';
	import { whenText } from './words.ts';

	interface Props {
		entries: (SeenLogEntry | LogEntry)[];
		/** The GM looks at what players get. */
		preview?: boolean;
		/** Players can look at the calendar. */
		open?: boolean;
	}
	let { entries, preview = false, open = true }: Props = $props();
	const as = $derived(preview ? '?as=player' : '');
</script>

{#snippet to(l: LogLink)}
	{#if l.kind === 'character'}<a href={resolve('/characters/[id]', { id: l.id })}>{l.name}</a>
	{:else if l.kind === 'entry'}<a href="{resolve('/world/[id]', { id: l.id })}{as}">{l.name}</a>
	{:else}<a href={resolve('/fights/[id]', { id: l.id })}>{l.name}</a> (fight){/if}
{/snippet}

{#each entries as e (e.id)}
	<article id={e.id}>
		<h3>
			{#if e.time}<span class="time">{timeText(e.time)}</span>{/if}
			{e.title}
			{#if 'gmNotes' in e}
				{#if e.seen}<span class="tag open">Players see it</span>
				{:else if e.shared}
					<span class="tag gm">
						{open ? `Players see it from ${whenText(e)}` : 'Shared, but the calendar is closed'}
					</span>
				{:else}<span class="tag gm">Only you see it</span>{/if}
			{/if}
		</h3>
		{#if e.text}<p class="pre">{e.text}</p>{/if}
		{#if 'gmNotes' in e && e.gmNotes}
			<p class="pre notes"><span class="muted">Your notes:</span> {e.gmNotes}</p>
		{/if}
		{#if e.links.length}
			<p class="muted small">
				About: {#each e.links as l, i (`${l.kind} ${l.id}`)}{i ? ', ' : ''}{@render to(l)}{/each}
			</p>
		{/if}
		{#if 'gmNotes' in e}
			<div class="acts">
				<a href={resolve('/calendar/log/[id]/edit', { id: e.id })} aria-label="Edit {e.title}">
					Edit
				</a>
				<form method="POST" action="?/share">
					<input type="hidden" name="id" value={e.id} />
					<input type="hidden" name="on" value={e.shared ? 'no' : 'yes'} />
					<button class="link" type="submit" aria-label="{e.shared ? 'Hide' : 'Share'} {e.title}">
						{e.shared ? 'Hide' : 'Share'}
					</button>
				</form>
				<form method="POST" action="?/remove">
					<input type="hidden" name="id" value={e.id} />
					<button class="link" type="submit" aria-label="Remove {e.title}">Remove</button>
				</form>
			</div>
		{/if}
	</article>
{/each}

<style>
	article {
		border-top: 1px solid var(--rule);
		padding: 0.75rem 0;
		overflow-wrap: anywhere;
	}
	article:first-of-type {
		border-top: 0;
		padding-top: 0;
	}
	article:target {
		background: #fff;
	}
	h3 {
		margin: 0;
		font-size: 1.1rem;
	}
	.time {
		color: var(--muted);
		font-weight: 400;
	}
	.pre {
		white-space: pre-wrap;
		margin: 0.35rem 0;
	}
	.notes {
		border-left: 4px solid var(--warn);
		padding-left: 0.6rem;
	}
	.small {
		font-size: 0.9rem;
		margin: 0.35rem 0;
	}
	.tag {
		font-family: 'Segoe UI', system-ui, sans-serif;
		font-weight: 400;
		white-space: normal;
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
	}
</style>
