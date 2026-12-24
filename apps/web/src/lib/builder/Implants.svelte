<script lang="ts">
	/**
	 * Section 8's augmentations. The GM installs and changes them. A player changes a list of what
	 * they ask for, which does nothing to the character until the GM agrees.
	 */
	import { ATTRIBUTE_ORDER, evaluate } from '@sw-char/engine';
	import { ATTRIBUTE_NAMES } from '#lib/format.ts';
	import { IMPLANT_TYPES, implantName, implantRequest, implantWhen } from '#lib/implants.ts';
	import type { EditSession } from './session.svelte.ts';

	let { b }: { b: EditSession } = $props();
	type Entry = (typeof b.doc.augmentations)[number];

	const implants = $derived(
		[...b.rules.all('augmentation')].sort((x, y) => x.name.localeCompare(y.name))
	);
	const skills = $derived([...b.rules.all('skill')].sort((x, y) => x.name.localeCompare(y.name)));
	/** A character built from Advances records when each went in; a finished sheet cannot. */
	const advances = $derived(
		b.doc.build.mode === 'ledger' ? b.doc.build.advances.length : undefined
	);
	/** The GM works on the implants themselves, a player on the ones they ask for. */
	const list = $derived((b.gm ? undefined : b.doc.implantsAsked) ?? b.doc.augmentations);
	const asked = $derived(implantRequest(b.snap, b.rules));
	const ev = $derived(
		b.gm || !asked ? b.ev : evaluate({ ...b.snap, augmentations: b.snap.implantsAsked! }, b.rules)
	);
	const strain = $derived(ev.derived.strain);
	const problems = $derived(
		ev.issues.filter((i) => i.code === 'strain' || i.ref?.startsWith('augmentation:'))
	);

	let id = $state('');
	let choice = $state('');
	let type = $state<Entry['type']>('cyber');
	const chosen = $derived(b.rules.get('augmentation', id));

	const plain = (l: Entry[]) => JSON.stringify(l.map((a) => [a.id, a.type, a.choice, a.installed]));
	function change(work: (l: Entry[]) => void) {
		if (b.gm) return work(b.doc.augmentations);
		const next = $state.snapshot(list) as Entry[];
		work(next);
		if (plain(next) === plain(b.doc.augmentations)) delete b.doc.implantsAsked;
		else b.doc.implantsAsked = next;
	}
	function install() {
		if (!id) return;
		change((l) =>
			l.push({
				id,
				type,
				...(advances !== undefined ? { installed: advances } : {}),
				...(chosen?.takes && choice.trim() ? { choice: choice.trim() } : {})
			})
		);
		id = choice = '';
	}
	const setChoice = (i: number, text: string) =>
		change((l) => {
			if (text.trim()) l[i]!.choice = text.trim();
			else delete l[i]!.choice;
		});
	const setInstalled = (i: number, text: string) =>
		change((l) => {
			if (text === '') delete l[i]!.installed;
			else l[i]!.installed = Number(text);
		});
	const setType = (i: number, t: string) => change((l) => (l[i]!.type = t as Entry['type']));
	const label = (a: Entry) => implantName(a, b.rules);
	const when = (n: number | undefined) => {
		const text = implantWhen(n);
		return text.charAt(0).toUpperCase() + text.slice(1);
	};
	/** Every time it could have gone in, and the one it has, though Advances were taken back since. */
	const times = (a: Entry) =>
		Array.from({ length: Math.max(advances ?? 0, a.installed ?? 0) + 1 }, (_, n) => n);
</script>

{#snippet traits(takes: 'attribute' | 'skill')}
	{#if takes === 'attribute'}
		{#each ATTRIBUTE_ORDER as a (a)}<option value={a}>{ATTRIBUTE_NAMES[a]}</option>{/each}
	{:else}
		{#each skills as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
	{/if}
{/snippet}

{#if !b.gm}
	<p>
		The GM must agree to any implant put in, changed or taken out. Say here what you want and save;
		until the GM agrees, the character stays as it is.
	</p>
{/if}
{#if asked}
	<div class="problem">
		<strong>{b.gm ? 'The player asks for a change' : 'Waiting for the GM'}</strong>
		{#if asked.added.length}<p>Put in: {asked.added.join('; ')}.</p>{/if}
		{#if asked.removed.length}<p>Take out: {asked.removed.join('; ')}.</p>{/if}
		{#if b.gm}
			<p class="muted">
				Agree or refuse on the character's page. Changing the implants here answers it too.
			</p>
		{:else}
			<button class="link" type="button" onclick={() => delete b.doc.implantsAsked}>
				Never mind: keep the ones I have
			</button>
		{/if}
	</div>
{/if}
{#if list.length}
	<p>
		<strong>Strain {strain.total} of a limit of {strain.limit}</strong> (maximum {strain.max}).
		{#if asked && !b.gm}<span class="muted">With what you ask for.</span>{/if}
	</p>
{/if}
{#each problems as p, i (i)}<p class="problem">{p.message}</p>{/each}

{#each list as a, i (i)}
	{const item = $derived(b.rules.get('augmentation', a.id))}
	{const takes = $derived(item?.takes)}
	<div class="taken">
		<div class="head">
			<strong>{label(a)}</strong>
			<span class="muted">Strain {item?.strain ?? 0}</span>
			<button
				class="link"
				type="button"
				aria-label="Remove {label(a)}"
				onclick={() => change((l) => l.splice(i, 1))}
			>
				Remove
			</button>
		</div>
		{#if item}<p class="muted">{item.summary}</p>{/if}
		<div class="add">
			{#if takes === 'attribute' || takes === 'skill'}
				<select
					aria-label="{label(a)}: which {takes}"
					value={a.choice ?? ''}
					onchange={(e) => setChoice(i, e.currentTarget.value)}
				>
					<option value="" disabled>Which {takes}…</option>
					{@render traits(takes)}
				</select>
			{:else if takes === 'text'}
				<input
					class="grow"
					aria-label="{label(a)}: details"
					placeholder="Details"
					maxlength="120"
					value={a.choice ?? ''}
					onchange={(e) => setChoice(i, e.currentTarget.value)}
				/>
			{/if}
			<select
				aria-label="{label(a)}: kind of implant"
				value={a.type}
				onchange={(e) => setType(i, e.currentTarget.value)}
			>
				{#each Object.entries(IMPLANT_TYPES) as [t, name] (t)}<option value={t}>
						{name}
					</option>{/each}
			</select>
			{#if advances !== undefined}
				<select
					aria-label="{label(a)}: when it went in"
					value={String(a.installed ?? '')}
					onchange={(e) => setInstalled(i, e.currentTarget.value)}
				>
					{#each times(a) as n (n)}<option value={String(n)}>{when(n)}</option>{/each}
					<option value="">{when(undefined)}</option>
				</select>
			{/if}
		</div>
	</div>
{:else}
	<p class="muted">None. Only the Sixth Republic installs them (Section 8).</p>
{/each}

<h3>{b.gm ? 'Install one' : 'Ask for one'}</h3>
<div class="add">
	<select aria-label="Implant" bind:value={id} onchange={() => (choice = '')}>
		<option value="">Choose an implant…</option>
		{#each implants as a (a.id)}<option value={a.id}>{a.name} (Strain {a.strain})</option>{/each}
	</select>
	{#if chosen?.takes === 'attribute' || chosen?.takes === 'skill'}
		<select aria-label="Trait" bind:value={choice}>
			<option value="" disabled>Which {chosen.takes}…</option>
			{@render traits(chosen.takes)}
		</select>
	{:else if chosen?.takes === 'text'}
		<input
			class="grow"
			aria-label="Details"
			placeholder="Details"
			bind:value={choice}
			maxlength="120"
		/>
	{/if}
	<select aria-label="Kind of implant" bind:value={type}>
		{#each Object.entries(IMPLANT_TYPES) as [t, name] (t)}<option value={t}>{name}</option>{/each}
	</select>
	<button
		class="secondary"
		type="button"
		disabled={!chosen || (!!chosen.takes && !choice.trim())}
		onclick={install}
	>
		{b.gm ? 'Install' : 'Ask for it'}
	</button>
</div>
{#if chosen}<p class="muted">{chosen.summary}</p>{/if}
{#if advances !== undefined}
	<p class="muted">
		An implant counts toward what an Edge requires only from when it went in. A new one goes in
		after the Advances taken so far.
	</p>
{/if}

<style>
	.problem {
		border-left: 3px solid var(--warn);
		padding: 0.2rem 0.8rem;
	}
	h3 {
		margin: 1rem 0 0.4rem;
	}
</style>
