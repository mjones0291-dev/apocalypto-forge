<script lang="ts">
	import Lines from '#lib/calendar/Lines.svelte';
	import Seen from '#lib/world/Seen.svelte';
	import Whole from '#lib/world/Whole.svelte';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const name = $derived(data.seen?.name ?? data.unseen?.name ?? data.entry?.name);
	const id = $derived(data.seen?.id ?? data.unseen?.id ?? '');
</script>

<svelte:head><title>{name} · Character Forge</title></svelte:head>

<p><a href="{resolve('/world')}{data.preview ? '?as=player' : ''}">The world</a></p>
{#if data.preview}
	<p class="card notice">
		{#if data.seen}This is what players see. A player whose own character belongs here also gets a
			link to its sheet.{:else}Players do not see {name}: to them it does not exist.{/if}
		<a href={resolve('/world/[id]', { id })}>Back to your own view</a>
	</p>
{/if}
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

{#if data.seen}
	<Seen seen={data.seen} preview={data.preview} sheet={data.sheet} />
	<Lines lines={data.log} preview={data.preview} />
{:else if data.entry}
	{#key data.entry.id}
		<Whole
			entry={data.entry}
			sheet={data.sheet}
			log={data.log}
			inside={data.inside}
			parent={data.parent}
			within={data.within}
			links={data.links}
			people={data.people}
			others={data.others}
			roster={data.roster}
		/>
	{/key}
{/if}
