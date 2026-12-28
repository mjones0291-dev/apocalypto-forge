<script lang="ts">
	/** The design, step by step. The slot count is in the bar, so it stays in view on a phone. */
	import { vehicleToughness } from '@sw-char/engine';
	import { untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { STATUS_NAMES } from '#lib/format.ts';
	import FrameStep from './FrameStep.svelte';
	import LoadsStep from './LoadsStep.svelte';
	import ModsStep from './ModsStep.svelte';
	import ReviewStep from './ReviewStep.svelte';
	import { VehicleSession, type VehicleSessionData } from './session.svelte.ts';
	import SlotTable from './SlotTable.svelte';
	import WeaponsStep from './WeaponsStep.svelte';
	import WeightStep from './WeightStep.svelte';

	let { data }: { data: VehicleSessionData } = $props();
	const s = untrack(() => new VehicleSession(data));

	const ALL = [
		{ name: 'Frame', view: FrameStep },
		{ name: 'Mods', view: ModsStep },
		{ name: 'Weapons', view: WeaponsStep },
		{ name: 'Loads and crew', view: LoadsStep },
		{ name: 'Weight and range', view: WeightStep },
		{ name: 'Review', view: ReviewStep }
	];
	const steps = $derived(
		s.locked
			? [
					{ name: 'Loads', view: LoadsStep },
					{ name: 'Review', view: ReviewStep }
				]
			: ALL
	);
	let index = $state(0);
	const step = $derived(steps[Math.min(index, steps.length - 1)]!);
	const at = $derived(steps.indexOf(step));
	const d = $derived(s.ev.derived);
	const slots = $derived(s.ev.slots);

	beforeNavigate((nav) => {
		if (!s.dirty) return;
		// Leaving the site: the browser asks. Leaving the page: ask here.
		if (nav.willUnload || !confirm('Leave without saving your changes?')) nav.cancel();
	});
	async function saveAndClose() {
		if (await s.save()) await goto(resolve('/vehicles/[id]', { id: s.id }));
	}
</script>

<svelte:head><title>{s.doc.name || 'Unnamed'} · Vehicle design</title></svelte:head>

<div class="wide">
	<div class="bar">
		<a href={resolve('/vehicles/[id]', { id: s.id })}>Back to the vehicle</a>
		<span class="tag">{STATUS_NAMES[s.status]}</span>
		<strong class={['slots', { error: slots.free < 0 }]} role="status">
			{slots.used} of {slots.total} slots
			{#if slots.ifGranted !== undefined}<span class="muted">
					({slots.ifGranted} if granted)
				</span>{/if}
		</strong>
		<span class={['message', { error: !!s.message && s.message !== 'Saved.' }]} role="status">
			{s.message === 'Saved.' && s.dirty ? '' : s.message}
			{#if s.dirty && !s.saving}<span class="muted">Unsaved changes</span>{/if}
		</span>
		<button type="button" disabled={!s.dirty || s.saving} onclick={() => s.save()}>
			{s.saving ? 'Saving…' : 'Save'}
		</button>
		<button class="secondary" type="button" disabled={s.saving} onclick={saveAndClose}>
			Save and close
		</button>
	</div>
	{#if s.locked}
		<p class="notice">
			The GM has approved this design. You can change what is aboard, its appearance and your notes,
			and ask for advanced areas.
		</p>
	{:else if s.status === 'submitted' && !s.gm}
		<p class="notice">This design is with the GM. If you change it, it is a draft again.</p>
	{/if}

	<nav aria-label="Steps">
		{#each steps as x, i (x.name)}
			<button
				type="button"
				class={{ current: x === step }}
				aria-current={x === step ? 'step' : undefined}
				onclick={() => (index = i)}
			>
				{i + 1}. {x.name}
			</button>
		{/each}
	</nav>

	<div class="grid">
		<section class="card panel">
			<step.view {s} />
			<div class="move">
				{#if at > 0}
					<button class="secondary" type="button" onclick={() => (index = at - 1)}>
						Back: {steps[at - 1]!.name}
					</button>
				{/if}
				{#if at < steps.length - 1}
					<button type="button" onclick={() => (index = at + 1)}>
						Next: {steps[at + 1]!.name}
					</button>
				{/if}
			</div>
		</section>
		<aside class="card" aria-label="The vehicle so far">
			<h2>{s.doc.name || 'Unnamed'}</h2>
			<p>
				Size {s.doc.size} ({d.frame}), Handling {d.handling > 0 ? '+' : ''}{d.handling}, {d.mph} mph,
				Toughness
				{vehicleToughness(d)}{d.heavyArmor ? ', Heavy Armor' : ''}, {d.wounds} Wounds, room for {d.places}
			</p>
			<SlotTable lines={s.ev.lines} full={slots.full} used={slots.used} total={slots.total} />
		</aside>
	</div>
</div>

<style>
	.bar {
		position: sticky;
		top: 0;
		z-index: 2;
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
		align-items: center;
		padding: 0.5rem 0;
		background: var(--paper);
	}
	.bar button {
		margin: 0;
	}
	.slots {
		white-space: nowrap;
	}
	.slots .muted {
		font-weight: 400;
	}
	.message {
		flex: 1;
		text-align: right;
	}
	.notice {
		border-left: 3px solid var(--warn);
		padding: 0.4rem 0.8rem;
		margin: 0.25rem 0 0.75rem;
	}
	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		margin-bottom: 0.75rem;
	}
	nav button {
		margin: 0;
		padding: 0.35rem 0.7rem;
		background: none;
		color: var(--ink);
		font-weight: 400;
		border: 1px solid transparent;
	}
	nav button.current {
		background: var(--card);
		border-color: var(--rule);
		font-weight: 700;
	}
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 380px;
		gap: 1rem;
		align-items: start;
	}
	aside {
		position: sticky;
		top: 3.5rem;
		max-height: calc(100vh - 4.5rem);
		overflow-y: auto;
	}
	aside h2,
	.panel :global(h2) {
		margin-top: 0;
	}
	.panel :global(button.step) {
		margin: 0;
		width: 2rem;
		padding: 0.15rem 0;
		background: transparent;
		color: var(--accent);
		border: 1px solid var(--accent);
	}
	.panel :global(.taken) {
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		background: #fff;
		padding: 0.6rem 0.8rem;
		margin-bottom: 0.5rem;
	}
	.panel :global(.taken p) {
		margin: 0.25rem 0 0;
		font-size: 0.9rem;
	}
	.panel :global(.taken .head) {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
		align-items: center;
	}
	.panel :global(.taken .head button.link) {
		margin-left: auto;
	}
	.panel :global(.add) {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}
	.panel :global(.add button) {
		margin: 0;
	}
	.panel :global(.add .grow) {
		flex: 1 1 200px;
		width: auto;
	}
	.panel :global(input.num) {
		display: block;
		width: 6rem;
	}
	.panel :global(label.check) {
		display: inline-flex;
		gap: 0.4rem;
		align-items: center;
		font-weight: 400;
		margin: 0.4rem 1rem 0 0;
	}
	.move {
		display: flex;
		gap: 0.5rem;
		margin-top: 1rem;
	}
	@media (max-width: 860px) {
		.grid {
			grid-template-columns: minmax(0, 1fr);
		}
		aside {
			position: static;
			max-height: none;
		}
	}
</style>
