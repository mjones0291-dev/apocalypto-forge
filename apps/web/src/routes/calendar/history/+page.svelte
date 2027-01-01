<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const when = (at: number) =>
		new Date(at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
</script>

<svelte:head><title>Done to the calendar · Character Forge</title></svelte:head>

<p><a href={resolve('/calendar')}>Calendar</a></p>
<h1>All that has been done</h1>
<p class="muted">
	The clock, the passing of time, the weather and the days' Vigor rolls, the newest first. Anything
	can be undone as long as nothing later has changed the same thing. What you write in the log is
	not in this list: each entry keeps what it said before on its own page.
</p>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

{#if data.steps.length}
	<ol class="card">
		{#each data.steps as s (s.id)}
			<li class={{ undone: s.undone }}>
				<span>
					<span class="what">{s.what}</span>
					{#if s.undone}<span class="tag">Undone</span>{/if}
					<br /><span class="muted small">
						{when(s.at)}{s.after ? `. First undo: ${s.after}` : ''}{s.why
							? `. ${s.why}`
							: ''}{s.note ? `. ${s.note}` : ''}
					</span>
				</span>
				{#if s.can}
					<form method="POST" action={s.undone ? '?/redo' : '?/undo'}>
						<input type="hidden" name="id" value={s.id} />
						<button
							class="secondary"
							type="submit"
							aria-label="{s.undone ? 'Do again' : 'Undo'}: {s.what}"
						>
							{s.undone ? 'Do again' : 'Undo'}
						</button>
					</form>
				{/if}
			</li>
		{/each}
	</ol>
	<details>
		<summary>Empty this list</summary>
		<form method="POST" action="?/clear" class="card">
			<p>
				The calendar stays as it is now, and nothing done until now can be undone any more. There is
				no way back from this.
			</p>
			<button type="submit">Empty it for good</button>
		</form>
	</details>
{:else}
	<p class="card">Nothing yet.</p>
{/if}

<style>
	ol {
		list-style: none;
		margin: 0 0 1rem;
		padding-block: 0.5rem;
	}
	li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		padding: 0.5rem 0;
		border-top: 1px solid var(--rule);
	}
	li:first-child {
		border-top: 0;
	}
	.undone .what {
		text-decoration: line-through;
	}
	.small {
		font-size: 0.85rem;
	}
	li button {
		margin: 0;
		white-space: nowrap;
	}
</style>
