<script lang="ts">
	/** The step by step builder: creation, then each Advance in order. */
	import Advances from './Advances.svelte';
	import Attributes from './Attributes.svelte';
	import { Builder, STEPS, type BuilderData } from './builder.svelte.ts';
	import Concept from './Concept.svelte';
	import Edges from './Edges.svelte';
	import Frame from './Frame.svelte';
	import Gear from './Gear.svelte';
	import Hindrances from './Hindrances.svelte';
	import ImplantsStep from './ImplantsStep.svelte';
	import Review from './Review.svelte';
	import Sidebar from './Sidebar.svelte';
	import Skills from './Skills.svelte';

	let { data }: { data: BuilderData } = $props();

	// One builder for one visit: later loads of the same page must not replace unsaved work.
	// svelte-ignore state_referenced_locally
	const b = new Builder(data);

	const PANELS = {
		concept: Concept,
		attributes: Attributes,
		skills: Skills,
		hindrances: Hindrances,
		edges: Edges,
		advances: Advances,
		implants: ImplantsStep,
		gear: Gear,
		review: Review
	};
	const Panel = $derived(PANELS[b.step]);
	const creation = ['attributes', 'skills', 'hindrances', 'edges'];
	const notice = $derived(
		b.buildLocked
			? 'This character is approved, so only gear, notes and descriptions can change. The GM grants Advances or reopens it.'
			: b.creationLocked && creation.includes(b.step)
				? 'This part is set; only the GM changes it.'
				: ''
	);
</script>

<Frame s={b} steps={STEPS} bind:step={b.step} {notice}>
	<Panel {b} />
	{#snippet sidebar()}<Sidebar {b} />{/snippet}
</Frame>
