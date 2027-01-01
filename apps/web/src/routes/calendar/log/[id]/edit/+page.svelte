<script lang="ts">
	import { resolve } from '$app/paths';
	import EntryForm from '#lib/calendar/EntryForm.svelte';
	import { whenText } from '#lib/calendar/words.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Edit {data.entry.title} · Character Forge</title></svelte:head>

<p>
	<a href={resolve('/calendar/[date]', { date: data.entry.date })}>Back without saving</a>
</p>
<h1>Edit {data.entry.title}</h1>
<EntryForm
	entry={data.entry}
	about={data.about}
	subjects={data.subjects}
	message={form?.message ?? ''}
	action="?/save"
/>

{#if data.versions.length}
	<details>
		<summary>What it said before ({data.versions.length})</summary>
		<ul>
			{#each data.versions as v (v.revision)}
				<li>
					<strong>{v.title}</strong> <span class="muted">{whenText(v)}</span>
					{#if v.text}<p class="pre">{v.text}</p>{/if}
					<form method="POST" action="?/putBack">
						<input type="hidden" name="base" value={data.entry.revision} />
						<input type="hidden" name="revision" value={v.revision} />
						<button class="link" type="submit">Put this back</button>
					</form>
				</li>
			{/each}
		</ul>
		<p class="muted">
			Your notes and what it was about go back with it. What it says now is kept here too.
		</p>
	</details>
{/if}

<style>
	details {
		margin-top: 1.5rem;
	}
	li {
		margin-bottom: 0.75rem;
		overflow-wrap: anywhere;
	}
	.pre {
		white-space: pre-wrap;
		margin: 0.25rem 0;
	}
</style>
