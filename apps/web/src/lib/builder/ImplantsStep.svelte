<script lang="ts">
	import type { Builder } from './builder.svelte.ts';
	import Implants from './Implants.svelte';

	let { b }: { b: Builder } = $props();
</script>

<h2>Implants</h2>
<Implants {b} />
