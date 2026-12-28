<script lang="ts">
	import VehicleEditor from '#lib/vehicle/VehicleEditor.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<VehicleEditor {data} />
