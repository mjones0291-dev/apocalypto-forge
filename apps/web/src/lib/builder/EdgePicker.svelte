<script lang="ts">
	import type { Rules, StepOptions } from '@sw-char/engine';
	import { cite } from '#lib/format.ts';
	import OptionList, { type Choice } from './OptionList.svelte';

	let { step, rules, onpick }: { step: StepOptions; rules: Rules; onpick: (id: string) => void } =
		$props();

	const GROUPS: Record<string, string> = { cyber: 'Cyberware' };
	const title = (s: string) => GROUPS[s] ?? s[0]!.toUpperCase() + s.slice(1);

	const choices = $derived(
		step.edges().map((o): Choice => {
			const e = rules.get('edge', o.id)!;
			return {
				key: o.id,
				name: e.name,
				status: o.status,
				reasons: o.reasons,
				summary: e.summary,
				cite: cite(e.source),
				group: title(e.category)
			};
		})
	);
	const sorted = $derived([...choices].sort((a, b) => a.name.localeCompare(b.name)));
</script>

<OptionList choices={sorted} {onpick} label="Edges" />
