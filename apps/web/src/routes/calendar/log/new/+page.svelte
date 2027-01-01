<script lang="ts">
	import { resolve } from '$app/paths';
	import EntryForm from '#lib/calendar/EntryForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>New log entry · Character Forge</title></svelte:head>

<p><a href={resolve('/calendar/log')}>The log</a></p>
<h1>New log entry</h1>
<EntryForm
	entry={data.entry}
	about={data.about}
	subjects={data.subjects}
	fromFight={data.fromFight}
	message={form?.message ?? ''}
/>
