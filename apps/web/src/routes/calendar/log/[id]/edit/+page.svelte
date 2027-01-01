<script lang="ts">
	import { resolve } from '$app/paths';
	import EntryForm from '#lib/calendar/EntryForm.svelte';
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
/>
