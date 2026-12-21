<script lang="ts">
	import LedgerEditor from '#lib/builder/LedgerEditor.svelte';
	import SheetEditor from '#lib/builder/SheetEditor.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

{#if data.doc.build.mode === 'sheet'}
	<SheetEditor {data} />
{:else}
	<LedgerEditor {data} />
{/if}
