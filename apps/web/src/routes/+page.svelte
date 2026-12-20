<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<h1>Roster</h1>
<div class="card">
	<p>
		Welcome, {data.user?.displayName}. The character builders arrive in later milestones: the rules
		data and engine first, then the PC builder, NPC and monster builders, random generation,
		printable sheets and Roll20 export.
	</p>
	<p class="muted">Ruleset: Apocalypto 2026 Rules Reference v2.0 (draft).</p>
</div>
