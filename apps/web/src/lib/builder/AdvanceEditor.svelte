<script lang="ts">
	import type { Advance, SkillOption } from '@sw-char/engine';
	import { ATTRIBUTE_NAMES, cite, describeAdvance, raiseLabel } from '#lib/format.ts';
	import { toAdvance, toEntry, type Builder } from './builder.svelte.ts';
	import EdgeFields from './EdgeFields.svelte';
	import EdgePicker from './EdgePicker.svelte';
	import OptionList, { type Choice } from './OptionList.svelte';

	let { b, n }: { b: Builder; n: number } = $props();

	const step = $derived(b.steps[n]!);
	const adv = $derived(b.snap.build.mode === 'ledger' ? b.snap.build.advances[n - 1] : undefined);
	const locked = $derived(b.advanceLocked(n));

	const KINDS = [
		{ id: 'edge', name: 'Edge' },
		{ id: 'skills', name: 'Skills' },
		{ id: 'attribute', name: 'Attribute' },
		{ id: 'hindrance', name: 'Buy off a Hindrance' }
	] as const;
	type Kind = (typeof KINDS)[number]['id'];
	const kindOf = (a: Advance | undefined): Kind =>
		(a && KINDS.find((k) => k.id in a)?.id) ?? 'edge';
	// The tab starts on what the Advance already is; after that it is the user's.
	// svelte-ignore state_referenced_locally
	let kind = $state<Kind>(kindOf(adv));

	const set = (a: Advance) => b.setAdvance(n, a);
	const edge = $derived(adv && 'edge' in adv ? adv : undefined);

	// ---- skills: up to two raises, worth 2 points ---------------------------------
	/** The last raise is being replaced: the Advance keeps it, and its place, until then. */
	let replacing = $state(false);
	const raises = $derived(adv && 'skills' in adv && !replacing ? adv.skills : []);
	const skillOptions = $derived(kind === 'skills' ? step.skills(raises) : []);
	const keyOf = (o: SkillOption) =>
		typeof o.raise === 'string' ? o.id : `${o.id}|${o.specialization ?? ''}`;
	const skillChoices = $derived(
		skillOptions
			// Two raises are of different skills, but both may be specializations of one (Section 4).
			.filter(
				(o) =>
					!raises.some((r) =>
						typeof r === 'string' || typeof o.raise === 'string'
							? (typeof r === 'string' ? r : r.id) === o.id
							: r.id === o.id &&
								(!step.state.skills.has(o.id) || r.specialization === o.specialization)
					)
			)
			.map((o): Choice => {
				const s = b.rules.get('skill', o.id)!;
				return {
					key: keyOf(o),
					name: raiseLabel(o, b.rules, step.state),
					status: o.status,
					reasons: o.reasons,
					meta: o.cost === 2 ? 'whole Advance' : o.cost === 1 ? 'half' : 'free',
					...(typeof o.raise === 'string' ? { summary: s.summary } : {}),
					group: ATTRIBUTE_NAMES[s.attribute]
				};
			})
	);
	function addRaise(key: string) {
		const o = skillOptions.find((x) => keyOf(x) === key);
		if (!o) return;
		set({ skills: [...raises, o.raise] });
		replacing = false;
	}
	function dropRaise(i: number) {
		const rest = raises.filter((_, j) => j !== i);
		if (rest.length) set({ skills: rest });
		else if (n < b.build.advances.length) replacing = true;
		else b.dropAdvance(n);
	}
	/** A new specialized skill, or a further specialization in the player's words, needs a name. */
	function specFor(r: (typeof raises)[number]) {
		const id = typeof r === 'string' ? r : r.id;
		const item = b.rules.get('skill', id);
		const isNew = !step.state.skills.has(id);
		if (!item?.specialized || (typeof r === 'string' && !isNew)) return undefined;
		return { id, list: isNew ? (item.specializations ?? []) : [], isNew };
	}
	function nameSpec(i: number, specialization: string) {
		const next = raises.map((r, j) =>
			j === i ? { id: typeof r === 'string' ? r : r.id, specialization } : r
		);
		set({ skills: next });
	}
	function nameLanguage(i: number, text: string) {
		set({ skills: raises.map((r, j) => (j === i ? { id: 'language', text } : r)) });
	}

	// ---- natural picks for a veteran --------------------------------------------------
	const natural = $derived(
		adv || locked
			? []
			: b.suggested.map((a, i) => ({
					i,
					a,
					name: describeAdvance(a, step.state, b.rules),
					...step.advance(a)
				}))
	);
	const attributes = $derived(kind === 'attribute' ? step.attributes() : []);
	const hindrances = $derived(kind === 'hindrance' ? step.hindrances() : []);
</script>

<div class="editor">
	{#if locked}
		{#if edge}
			<EdgeFields
				entry={toEntry(edge)}
				{step}
				rules={b.rules}
				locked
				readonly={b.buildLocked}
				settledPowers={b.settledPowers(n)}
				onchange={(e) => set(toAdvance(e))}
			/>
		{/if}
	{:else}
		{#if natural.length}
			<div class="natural">
				<strong>Natural picks</strong>
				<span class="muted">what this character's own sheet points to</span>
				<div class="picks">
					{#each natural as p (p.i)}
						<button
							class="secondary"
							type="button"
							disabled={p.status === 'blocked'}
							title={p.reasons.join(' ')}
							onclick={() => {
								kind = kindOf(p.a);
								set(p.a);
							}}
						>
							{p.name}{p.status === 'gm' ? ' (ask the GM)' : ''}
						</button>
					{/each}
				</div>
				{#each natural.filter((p) => p.status === 'blocked') as p (p.i)}
					<p class="why">{p.name}, not yet: {p.reasons.join(' ')}</p>
				{/each}
			</div>
		{/if}

		<div class="kinds" role="group" aria-label="What the Advance buys">
			{#each KINDS as k (k.id)}
				<button
					type="button"
					class={kind === k.id ? '' : 'secondary'}
					aria-pressed={kind === k.id}
					onclick={() => (kind = k.id)}
				>
					{k.name}
				</button>
			{/each}
			{#if adv}
				<button
					class="link drop"
					type="button"
					onclick={() => {
						b.dropAdvance(n);
						b.slot = null;
					}}
				>
					Remove this Advance
				</button>
			{/if}
		</div>
		{#if adv && n < b.build.advances.length}
			<p class="muted">
				To swap this Advance, choose something else here. Removing it moves every later Advance up
				one, which can put it in a different Rank.
			</p>
		{/if}

		{#if kind === 'edge'}
			{#if edge}
				{const item = $derived(b.rules.get('edge', edge.edge))}
				<p>
					<strong>{b.rules.name('edge', edge.edge)}</strong>
					{#if item}<span class="muted">{cite(item.source)}</span> {item.summary}{/if}
				</p>
				<EdgeFields
					entry={toEntry(edge)}
					{step}
					rules={b.rules}
					loose={b.loose}
					onchange={(e) => set(toAdvance(e))}
				/>
				<details>
					<summary>Choose a different Edge</summary>
					<EdgePicker {step} rules={b.rules} onpick={(id) => set({ edge: id })} />
				</details>
			{:else}
				<EdgePicker {step} rules={b.rules} onpick={(id) => set({ edge: id })} />
			{/if}
		{:else if kind === 'attribute'}
			<p class="muted">Once per Rank; at Legendary, every other Advance.</p>
			<div class="picks">
				{#each attributes as o (o.id)}
					{const id = $derived(o.id as keyof typeof ATTRIBUTE_NAMES)}
					<button
						type="button"
						class={adv && 'attribute' in adv && adv.attribute === id ? '' : 'secondary'}
						disabled={o.status === 'blocked'}
						title={o.reasons.join(' ')}
						onclick={() => set({ attribute: id })}
					>
						{ATTRIBUTE_NAMES[id]} d{step.state.attributes[id]}{step.state.attributes[id] < 12
							? ` → d${step.state.attributes[id] + 2}`
							: ''}
					</button>
				{/each}
			</div>
			{#if attributes.length && attributes.every((o) => o.reasons.length)}
				<p class="error">{attributes[0]!.reasons.join(' ')}</p>
			{/if}
		{:else if kind === 'skills'}
			<p class="muted">
				Two skills below their linked attributes, or one at or above it. A new skill at d4, or a
				further specialization, counts as one of the two.
			</p>
			{#each raises as r, i (i)}
				{const spec = $derived(specFor(r))}
				<div class="raise">
					<strong>{describeAdvance({ skills: [r] }, step.state, b.rules)}</strong>
					{#if spec}
						{#if spec.list.length}
							<select
								aria-label="Specialization"
								value={typeof r === 'string' ? '' : (r.specialization ?? '')}
								onchange={(e) => nameSpec(i, e.currentTarget.value)}
							>
								<option value="" disabled>Specialization…</option>
								{#each spec.list as s (s)}<option value={s}>{s}</option>{/each}
							</select>
						{:else if spec.isNew || !b.rules.get('skill', spec.id)?.specializations?.length}
							<input
								aria-label="Specialization"
								placeholder="Specialization"
								maxlength="80"
								value={typeof r === 'string' ? '' : (r.specialization ?? '')}
								oninput={(e) => nameSpec(i, e.currentTarget.value)}
							/>
						{/if}
					{:else if (typeof r === 'string' ? r : r.id) === 'language' && !step.state.skills.has('language')}
						<input
							aria-label="Language"
							placeholder="Which language"
							maxlength="80"
							value={typeof r === 'string' ? '' : (r.text ?? '')}
							oninput={(e) => nameLanguage(i, e.currentTarget.value)}
						/>
					{/if}
					<button class="link" type="button" onclick={() => dropRaise(i)}>Remove</button>
				</div>
			{/each}
			{#if replacing && adv}
				<p>
					Choose what to take instead of {describeAdvance(adv, step.state, b.rules)}.
					<button class="link" type="button" onclick={() => (replacing = false)}>Keep it</button>
				</p>
			{/if}
			{#if raises.length < 2}
				<OptionList choices={skillChoices} onpick={addRaise} label="skills" />
			{/if}
		{:else}
			<div class="picks">
				{#each hindrances as h (h.id)}
					<button
						class="secondary"
						type="button"
						disabled={h.status === 'blocked'}
						title={h.reasons.join(' ')}
						onclick={() => set({ hindrance: h.id, to: h.to })}
					>
						{b.rules.name('hindrance', h.id)}: {h.to === 'minor' ? 'Major to Minor' : 'buy off'}
						{#if h.status === 'gm'}(ask the GM){/if}
					</button>
				{:else}
					<p class="muted">There is no Hindrance to buy off.</p>
				{/each}
			</div>
		{/if}
	{/if}
</div>

<style>
	.editor {
		margin-top: 0.6rem;
		padding-top: 0.6rem;
		border-top: 1px solid var(--rule);
	}
	.kinds,
	.picks {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
	}
	.kinds button:not(.link),
	.picks button {
		margin: 0;
		padding: 0.3rem 0.7rem;
	}
	.picks button {
		font-weight: 400;
	}
	.drop {
		margin-left: auto;
	}
	.natural {
		padding: 0.6rem 0.8rem;
		margin-bottom: 0.75rem;
		border-left: 3px solid #c9a24a;
	}
	.natural .picks {
		margin-top: 0.4rem;
	}
	.why {
		margin: 0.4rem 0 0;
		font-size: 0.88rem;
		color: var(--muted);
	}
	.raise {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
		align-items: center;
		padding: 0.4rem 0;
	}
	.raise select,
	.raise input {
		width: auto;
	}
	details {
		margin-top: 0.75rem;
	}
</style>
