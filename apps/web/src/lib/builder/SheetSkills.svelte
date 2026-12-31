<script lang="ts">
	import type { SkillEntry } from '@sw-char/engine';
	import { ATTRIBUTE_NAMES } from '#lib/format.ts';
	import { onTheSheet } from './on-the-sheet.ts';
	import type { SheetBuilder } from './sheet.svelte.ts';
	import { listed } from './specializing.ts';
	import TraitFields from './TraitFields.svelte';

	let { b }: { b: SheetBuilder } = $props();

	const title = (s: SkillEntry) => s.name ?? b.rules.name('skill', s.id);
	/** Alphabetical, with each entry's place in the document. */
	const rows = $derived(
		b.build.skills
			.map((s, i) => ({ s, i, item: b.rules.get('skill', s.id), title: title(s) }))
			.sort((x, y) => x.title.localeCompare(y.title))
	);
	const missing = $derived(
		b.rules
			.all('skill')
			.filter((s) => !b.build.skills.some((x) => x.id === s.id))
			.sort((x, y) => x.name.localeCompare(y.name))
	);

	function add(id: string, name?: string) {
		if (!id || b.build.skills.some((s) => s.id === id)) return;
		b.build.skills.push({ id, die: 6, specializations: [], ...(name ? { name } : {}) });
	}
	function setBonus(i: number, n: number) {
		if (n) b.build.skills[i]!.bonus = n;
		else delete b.build.skills[i]!.bonus;
	}
	function toggleSpec(i: number, spec: string, on: boolean) {
		const s = b.build.skills[i]!;
		s.specializations = on
			? [...s.specializations, spec]
			: s.specializations.filter((x) => x !== spec);
	}
	const setSpecs = (i: number, text: string) =>
		(b.build.skills[i]!.specializations = text
			.split(',')
			.map((x) => x.trim())
			.filter(Boolean));
	function setText(i: number, text: string) {
		if (text) b.build.skills[i]!.text = text;
		else delete b.build.skills[i]!.text;
	}

	let own = $state('');
	/** Something it rolls that the ruleset has no skill for: "Arcane (the Ways)". */
	function addOwn(e: SubmitEvent) {
		e.preventDefault();
		const name = own.trim();
		const id = name
			.toLowerCase()
			.normalize('NFKD')
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '');
		if (!id) return;
		const known = b.rules.all('skill').find((s) => s.id === id);
		add(id, known ? undefined : name);
		own = '';
	}
</script>

<h2>Skills</h2>
{#each rows as r (r.s.id)}
	{const extra = $derived(onTheSheet(b.ev, r.s.id, b.rules))}
	<div class="taken">
		<div class="head">
			<strong>{r.title}</strong>
			<TraitFields
				name={r.title}
				die={r.s.die}
				bonus={r.s.bonus ?? 0}
				ondie={(d) => (b.build.skills[r.i]!.die = d)}
				onbonus={(n) => setBonus(r.i, n)}
			/>
			<span class="muted">{r.item ? ATTRIBUTE_NAMES[r.item.attribute] : 'Your own'}</span>
			{#if extra}<strong>{extra}</strong>{/if}
			<button
				class="link"
				type="button"
				aria-label="Remove {r.title}"
				onclick={() => b.build.skills.splice(r.i, 1)}
			>
				Remove
			</button>
		</div>
		{#if r.item?.specialized}
			{#if r.item.specializations?.length}
				{#each listed(r.item.specializations, r.s.specializations) as spec (spec)}
					<label class="check">
						<input
							type="checkbox"
							checked={r.s.specializations.includes(spec)}
							onchange={(e) => toggleSpec(r.i, spec, e.currentTarget.checked)}
						/>
						{spec}
					</label>
				{/each}
			{:else}
				<input
					aria-label="{r.title}: specializations"
					placeholder="Specializations, with commas between"
					maxlength="200"
					value={r.s.specializations.join(', ')}
					onchange={(e) => setSpecs(r.i, e.currentTarget.value)}
				/>
			{/if}
		{/if}
		{#if r.s.id === 'language'}
			<input
				aria-label="Which language"
				placeholder="Which language"
				maxlength="80"
				value={r.s.text ?? ''}
				oninput={(e) => setText(r.i, e.currentTarget.value)}
			/>
		{/if}
	</div>
{:else}
	<p class="muted">None yet. An untrained roll is d4−2.</p>
{/each}

<label for="add-skill">Add a skill</label>
<select
	id="add-skill"
	value=""
	onchange={(e) => {
		add(e.currentTarget.value);
		e.currentTarget.value = '';
	}}
>
	<option value="">Choose a skill…</option>
	{#each missing as s (s.id)}
		<option value={s.id}>{s.name} ({ATTRIBUTE_NAMES[s.attribute]})</option>
	{/each}
</select>

<h4>Add one the rules do not list</h4>
<form class="add" onsubmit={addOwn}>
	<input class="grow" aria-label="Skill name" placeholder="Name" maxlength="60" bind:value={own} />
	<button class="secondary" type="submit" disabled={!own.trim()}>Add</button>
</form>

<style>
	h4 {
		margin: 1rem 0 0.4rem;
	}
</style>
