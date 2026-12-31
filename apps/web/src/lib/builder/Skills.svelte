<script lang="ts">
	import { creationBudget, priceSkill, type Die } from '@sw-char/engine';
	import { ATTRIBUTE_NAMES, describeAdvance } from '#lib/format.ts';
	import type { Builder } from './builder.svelte.ts';
	import { onTheSheet } from './on-the-sheet.ts';
	import { listed, startOf } from './specializing.ts';

	let { b }: { b: Builder } = $props();

	const c = $derived(b.build.creation);
	const all = $derived([...b.rules.all('skill')].sort((x, y) => x.name.localeCompare(y.name)));
	const coreChoices = $derived(b.rules.setting('coreSkillChoice', '').split('|').filter(Boolean));
	const isCore = (id: string) => !!b.rules.get('skill', id)?.core || id === c.coreSkill;
	const used = $derived(b.ev.build?.creationSkillPoints ?? 0);
	const budget = $derived(creationBudget(c, b.rules));
	const allowed = $derived(budget.skills + budget.smartsSkills);
	/** Points in skills not linked to Smarts, which Elderly's further points cannot buy. */
	const elsewhere = $derived(used - (b.ev.build?.creationSmartsPoints ?? 0));
	const over = $derived(used > allowed || elsewhere > budget.skills);

	/** Skills an older draft took that this campaign does not use: here only to be taken off. */
	const unused = $derived(c.skills.filter((s) => !b.rules.get('skill', s.id)));
	const drop = (id: string) => (b.build.creation.skills = c.skills.filter((s) => s.id !== id));

	const entry = (id: string) => c.skills.find((s) => s.id === id);
	const dieOf = (id: string): number => entry(id)?.die ?? (isCore(id) ? 4 : 0);

	/** The entry to edit; a core skill at d4 has none until something about it changes. */
	function own(id: string) {
		if (!entry(id)) b.build.creation.skills.push({ id, die: 4, specializations: [] });
		return b.build.creation.skills.find((s) => s.id === id)!;
	}
	function raise(id: string) {
		const die = dieOf(id);
		const s = own(id);
		if (die) s.die = (die + 2) as Die;
	}
	function lower(id: string) {
		const s = own(id);
		if (s.die > 4) s.die = (s.die - 2) as Die;
		else b.build.creation.skills = c.skills.filter((x) => x.id !== id);
	}
	/** What the next step costs: 1 up to the linked attribute, 2 past it. */
	function nextCost(id: string): number {
		const die = dieOf(id);
		const attribute = c.attributes[b.rules.get('skill', id)!.attribute];
		const at = (d: number) => (d ? priceSkill(d as Die, attribute, isCore(id)) : 0);
		return at(die ? die + 2 : 4) - at(die);
	}
	const affords = (id: string, cost: number) =>
		used + cost <= allowed &&
		(b.rules.get('skill', id)!.attribute === 'smarts' || elsewhere + cost <= budget.skills);
	function toggleSpec(id: string, spec: string, on: boolean) {
		const s = own(id);
		s.specializations = on
			? [...s.specializations, spec]
			: s.specializations.filter((x) => x !== spec);
	}
	/** What Advances do to a skill after creation, in words, with the specialization each one buys. */
	const later = (id: string) =>
		b.build.advances.flatMap((adv, i) => {
			const before = b.steps[i + 1]?.state;
			if (!('skills' in adv) || !before) return [];
			return adv.skills
				.filter((r) => (typeof r === 'string' ? r : r.id) === id)
				.map((r) => ({
					n: i + 1,
					spec: typeof r === 'string' ? undefined : r.specialization,
					text: describeAdvance({ skills: [r] }, before, b.rules)
				}));
		});
	function openAdvance(n: number) {
		b.slot = n;
		b.step = 'advances';
	}
	/** Craft's specializations are the player's own words, one per line of the field. */
	const setSpecs = (id: string, text: string) =>
		(own(id).specializations = text
			.split(',')
			.map((x) => x.trim())
			.filter(Boolean));
	function setText(id: string, text: string) {
		const s = own(id);
		if (text) s.text = text;
		else delete s.text;
	}
</script>

<h2>Skills at creation</h2>
<p>
	<strong class={{ over }}>{used} of {allowed} points used.</strong>
	A step costs 1 up to the linked attribute and 2 past it.
	{#if budget.smartsSkills}
		{budget.because.smartsSkills.join(' and ')} gives {budget.smartsSkills} of them for skills linked
		to Smarts only: {elsewhere} of {budget.skills} are in other skills.
	{/if}
	What Advances and implants add later is noted beside each skill.
	{#if budget.because.skills.length}
		<span class="muted">{budget.because.skills.join(' and ')} lowers what you start with.</span>
	{/if}
</p>
<label for="core">Fifth core skill (Section 4)</label>
<select id="core" bind:value={b.build.creation.coreSkill} disabled={b.creationLocked}>
	{#each coreChoices as id (id)}<option value={id}>{b.rules.name('skill', id)}</option>{/each}
</select>

{#each unused as s (s.id)}
	<p>
		<strong>{b.rules.name('skill', s.id)} d{s.die}</strong> is not used in this campaign.
		{#if !b.creationLocked}
			<button class="link" type="button" onclick={() => drop(s.id)}>Remove</button>
		{/if}
	</p>
{/each}

<table>
	<thead><tr><th>Skill</th><th>Die</th><th></th><th>What it does</th></tr></thead>
	<tbody>
		{#each all as s (s.id)}
			{const die = $derived(dieOf(s.id))}
			{const cost = $derived(nextCost(s.id))}
			{const more = $derived(later(s.id))}
			{const extra = $derived(onTheSheet(b.ev, s.id, b.rules))}
			{const start = $derived(die ? undefined : startOf(s.id, b.build.advances, b.steps, b.rules))}
			<tr class={{ has: die > 0 }}>
				<td>
					<strong>{s.name}</strong>
					<span class="muted small under">
						{ATTRIBUTE_NAMES[s.attribute]}{isCore(s.id) ? ', core' : ''}
					</span>
				</td>
				<td class="die">{die ? `d${die}` : '—'}</td>
				<td class="steps">
					<button
						class="step"
						type="button"
						aria-label="Lower {s.name}"
						disabled={b.creationLocked || !die || (isCore(s.id) && die === 4)}
						onclick={() => lower(s.id)}
					>
						−
					</button>
					<button
						class="step"
						type="button"
						aria-label="Raise {s.name}"
						title={die === 12 ? '' : `Costs ${cost}`}
						disabled={b.creationLocked || die === 12 || (!affords(s.id, cost) && !b.loose)}
						onclick={() => raise(s.id)}
					>
						+
					</button>
				</td>
				<td>
					<span class="muted small">{s.summary}</span>
					{#if die && s.specialized}
						{#if s.specializations?.length}
							<fieldset disabled={b.creationLocked}>
								<legend>Specializations: the first is free, each other one costs a point</legend>
								{#each listed(s.specializations, entry(s.id)?.specializations ?? []) as spec (spec)}
									{const has = $derived(entry(s.id)?.specializations.includes(spec) ?? false)}
									{const by = $derived(more.find((m) => m.spec === spec)?.n)}
									<label class="spec">
										<input
											type="checkbox"
											checked={has}
											disabled={!has && by !== undefined}
											onchange={(e) => toggleSpec(s.id, spec, e.currentTarget.checked)}
										/>
										{spec}{by ? ` (Advance ${by})` : ''}
									</label>
								{/each}
							</fieldset>
						{:else}
							<label for="spec-{s.id}">
								Specialization, in your words (commas between; each past the first costs a point)
							</label>
							<input
								id="spec-{s.id}"
								maxlength="200"
								disabled={b.creationLocked}
								value={entry(s.id)?.specializations.join(', ') ?? ''}
								onchange={(e) => setSpecs(s.id, e.currentTarget.value)}
							/>
						{/if}
					{/if}
					{#if start}
						{const locked = $derived(b.advanceLocked(start.n))}
						{#if start.field.choices.length}
							<fieldset disabled={locked}>
								<legend>
									Specialization it starts with, in Advance {start.n}; an Advance can add others
								</legend>
								{#each start.field.choices as c (c.key)}
									{const by = $derived(more.find((m) => m.n !== start.n && m.spec === c.name)?.n)}
									<label class="spec">
										<input
											type="radio"
											name="start-{s.id}"
											checked={c.key === start.field.value}
											disabled={by !== undefined && c.key !== start.field.value}
											onchange={() => b.setAdvance(start.n, start.becomes(c.raise))}
										/>
										{c.name}{by ? ` (Advance ${by})` : ''}
									</label>
								{/each}
							</fieldset>
						{:else}
							<label for="start-{s.id}">
								Specialization it starts with, in Advance {start.n}, in your words
							</label>
							<input
								id="start-{s.id}"
								maxlength="80"
								disabled={locked}
								value={start.field.words}
								oninput={(e) =>
									b.setAdvance(
										start.n,
										start.becomes({ id: s.id, specialization: e.currentTarget.value })
									)}
							/>
						{/if}
					{/if}
					{#each more as m, i (i)}
						<span class="small under">
							<button class="link" type="button" onclick={() => openAdvance(m.n)}>
								Advance {m.n}
							</button>: {m.text}
						</span>
					{/each}
					{#if extra}<strong class="small under">{extra}</strong>{/if}
					{#if die && s.id === 'language'}
						<label for="text-{s.id}">Which language</label>
						<input
							id="text-{s.id}"
							maxlength="80"
							disabled={b.buildLocked}
							value={entry(s.id)?.text ?? ''}
							oninput={(e) => setText(s.id, e.currentTarget.value)}
						/>
					{/if}
				</td>
			</tr>
		{/each}
	</tbody>
</table>

<style>
	.over {
		color: var(--accent);
	}
	.small {
		font-size: 0.88rem;
	}
	.under {
		display: block;
	}
	.die {
		font-weight: 700;
	}
	.steps {
		white-space: nowrap;
	}
	tr.has {
		background: #fff;
	}
	fieldset {
		border: 0;
		margin: 0.4rem 0 0;
		padding: 0;
	}
	legend {
		font-size: 0.85rem;
		font-weight: 600;
		padding: 0;
	}
	.spec {
		display: inline-flex;
		gap: 0.3rem;
		align-items: center;
		margin: 0.2rem 0.9rem 0 0;
		font-weight: 400;
	}
</style>
