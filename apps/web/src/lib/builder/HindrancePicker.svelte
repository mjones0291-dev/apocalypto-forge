<script lang="ts">
	import type { Rules } from '@sw-char/engine';
	import { cite } from '#lib/format.ts';
	import OptionList, { type Choice } from './OptionList.svelte';

	let {
		rules,
		have,
		onpick
	}: { rules: Rules; have: { id: string }[]; onpick: (id: string) => void } = $props();

	const SEVERITY = { 'minor-or-major': 'Minor or Major', major: 'Major', minor: 'Minor' } as const;

	const choices = $derived(
		rules
			.all('hindrance')
			.filter((h) => !have.some((x) => x.id === h.id))
			.sort((x, y) => x.name.localeCompare(y.name))
			.map((h): Choice => ({
				key: h.id,
				name: h.name,
				status: h.access === 'gm' ? 'gm' : 'ok',
				meta: SEVERITY[h.severity],
				summary: h.summary,
				cite: cite(h.source)
			}))
	);
</script>

<OptionList {choices} {onpick} label="Hindrances" />
