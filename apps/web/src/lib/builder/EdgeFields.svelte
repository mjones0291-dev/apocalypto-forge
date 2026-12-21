<script lang="ts">
	/** What an Edge already taken still names: its choice, and the powers it brings. */
	import type { EdgeEntry, Option, Rules, StepOptions } from '@sw-char/engine';
	import { choiceName, cite } from '#lib/format.ts';
	import { RANK_NAMES } from '@sw-char/engine';
	import OptionList, { type Choice } from './OptionList.svelte';

	let {
		entry,
		step,
		rules,
		locked = false,
		settledPowers = [],
		readonly = false,
		loose = false,
		onchange
	}: {
		entry: EdgeEntry;
		step: StepOptions;
		rules: Rules;
		/** The Edge and its choice are settled; only powers left open may be chosen. */
		locked?: boolean;
		settledPowers?: string[];
		readonly?: boolean;
		/** An NPC may know more powers than its Edges bring. */
		loose?: boolean;
		onchange: (entry: EdgeEntry) => void;
	} = $props();

	const uid = $props.id();
	let more = $state(false);
	const item = $derived(rules.get('edge', entry.id));
	const choices = $derived(locked ? undefined : step.choices(entry.id));
	const slots = $derived(step.powerSlots(entry));
	const powers = $derived(entry.powers ?? []);
	const powerChoices = $derived.by(() => {
		if (readonly || !slots || (slots <= powers.length && !loose)) return [];
		return step
			.powers(entry)
			.filter((o) => !powers.includes(o.id))
			.map((o): Choice => {
				const p = rules.get('power', o.id)!;
				return {
					key: o.id,
					name: p.name,
					status: o.status,
					reasons: o.reasons,
					meta: `${RANK_NAMES[p.rank]}, ${p.pp} PP`,
					summary: p.summary,
					cite: cite(p.source)
				};
			});
	});

	function choose(choice: string) {
		const next: EdgeEntry = { ...entry };
		if (choice) next.choice = choice;
		else delete next.choice;
		// Another Arcane Background has another list, and its own required powers.
		if (item?.takes === 'arcane-background') {
			const required = rules.get('arcane-background', choice)?.requiredPowers ?? [];
			next.powers = [...required];
		}
		onchange(next);
	}
	/** "Blessed (needs Faith d4)" for a choice that is not open yet. */
	function choiceLabel(o: Option): string {
		const name = choiceName(entry.id, o.id, rules);
		if (o.status !== 'blocked' || o.id === entry.choice) return name;
		const why = o.reasons.join(' ').replaceAll(`${name} `, '').replace(/\.$/, '');
		return `${name} (${why})`;
	}
	const setPowers = (list: string[]) => onchange({ ...entry, powers: list });
</script>

{#if item?.takes && !locked && !readonly}
	<label for="{uid}-choice">
		{item.takes === 'arcane-background' ? 'Which background' : `Which ${item.takes}`}
	</label>
	{#if choices}
		<select
			id="{uid}-choice"
			value={entry.choice ?? ''}
			onchange={(e) => choose(e.currentTarget.value)}
		>
			<option value="">Choose…</option>
			{#each choices as c (c.id)}
				<option value={c.id} disabled={c.status === 'blocked' && c.id !== entry.choice}>
					{choiceLabel(c)}
				</option>
			{/each}
		</select>
	{:else}
		<input
			id="{uid}-choice"
			maxlength="120"
			value={entry.choice ?? ''}
			oninput={(e) => choose(e.currentTarget.value)}
		/>
	{/if}
{/if}

{#if slots > 0}
	<p class="count">
		<strong>Powers</strong>
		{loose
			? `${powers.length} chosen; the Edge brings ${slots}`
			: `${powers.length} of ${slots} chosen`}
	</p>
	{#if powers.length}
		<ul class="chosen">
			{#each powers as id, i (id)}
				<li>
					{rules.name('power', id)}
					{#if !readonly && !settledPowers.includes(id)}
						<button
							class="link"
							type="button"
							aria-label="Remove {rules.name('power', id)}"
							onclick={() => setPowers(powers.filter((_, j) => j !== i))}
						>
							Remove
						</button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if powerChoices.length && (slots > powers.length || more)}
		<OptionList choices={powerChoices} label="powers" onpick={(id) => setPowers([...powers, id])} />
	{:else if powerChoices.length}
		<button class="secondary" type="button" onclick={() => (more = true)}>Add more powers</button>
	{/if}
{/if}

<style>
	.count {
		margin: 0.75rem 0 0.25rem;
	}
	.chosen {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.chosen li {
		padding: 0.15rem 0.6rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		background: #fff;
	}
	.chosen button {
		margin-left: 0.4rem;
		font-size: 0.85rem;
	}
</style>
