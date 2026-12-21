<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import LevelButtons from '#lib/builder/LevelButtons.svelte';
	import Rich from '#lib/Rich.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const r = $derived(data.request);
	const gm = $derived(data.user?.role === 'gm');
	const groups = $derived([...new Set(data.archetypes.map((a) => a.group))]);
	const printed = $derived(!r.person && r.advances === r.least && r.wildCard === r.usual);

	let thinking = $state(false);
	let settings: HTMLFormElement;
	let level: HTMLInputElement;
	let wild: HTMLSelectElement | undefined = $state();
	const show = () => settings.requestSubmit();
	async function setLevel(n: number) {
		level.value = String(n);
		await tick();
		show();
	}
	/**
	 * The GM's archetypes have a level of their own and are Wild Cards or Extras as printed, so
	 * neither is carried over to or from them. A field that is off is left out of the address.
	 */
	function setArchetype(e: Event & { currentTarget: HTMLSelectElement }) {
		const next = data.archetypes.find((a) => a.id === e.currentTarget.value);
		const off = !next?.person || !r.person;
		level.disabled = off;
		if (wild) wild.disabled = off;
		show();
		level.disabled = false;
		if (wild) wild.disabled = false;
	}

	const LOCKS = [
		{ id: 'person', label: 'Name, sex and age' },
		{ id: 'hindrances', label: 'Hindrances' },
		{ id: 'attributes', label: 'Starting attributes' },
		{ id: 'rest', label: 'The whole build' }
	];
	const locks = $derived(
		LOCKS.filter((l) => (l.id === 'person' ? r.named : r.person || l.id === 'rest'))
	);
</script>

<svelte:head><title>Generate · Character Forge</title></svelte:head>

<h1>Generate a character</h1>
<p class="muted">
	A finished, legal character, chosen at random the way its archetype leans. Save it to the roster
	to use it or change it.
	{#if gm}For a whole band at once, <a href={resolve('/generate/squad')}>make a squad</a>.{/if}
</p>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

{#if data.ai}
	<form method="POST" action="?/idea" class="card" onsubmit={() => (thinking = true)}>
		<label for="idea">Describe someone</label>
		<p class="muted idea">
			Claude picks the archetype and what to look for; the generator makes several dozen by the
			rules and shows the closest.
		</p>
		<div class="ask">
			<input
				id="idea"
				name="idea"
				maxlength="300"
				required
				autocomplete="off"
				placeholder="A deserter from the Fort who hears the dead"
				value={data.idea}
			/>
			<input type="hidden" name="kind" value={r.kind} />
			<button type="submit" disabled={thinking}>{thinking ? 'Looking…' : 'Find them'}</button>
		</div>
	</form>
{/if}

<form method="GET" class="card" bind:this={settings}>
	<div class="fields">
		<div>
			<label for="archetype">Archetype</label>
			<select id="archetype" name="archetype" value={r.archetype} onchange={setArchetype}>
				{#each groups as g (g)}
					<optgroup label={g}>
						{#each data.archetypes.filter((a) => a.group === g) as a (a.id)}
							<option value={a.id}>{a.name}</option>
						{/each}
					</optgroup>
				{/each}
			</select>
		</div>
		{#if gm && r.person}
			<div>
				<label for="kind">For</label>
				<select id="kind" name="kind" value={r.kind} onchange={show}>
					<option value="npc">An NPC</option>
					<option value="pc">A player character</option>
				</select>
			</div>
		{/if}
		{#if r.kind === 'npc'}
			<div>
				<label for="wild">Wild Card or Extra</label>
				<select
					id="wild"
					name="wild"
					value={r.wildCard ? 'yes' : 'no'}
					onchange={show}
					bind:this={wild}
				>
					<option value="yes">Wild Card</option>
					<option value="no">Extra</option>
				</select>
			</div>
		{/if}
		{#if r.named && (r.person || r.wildCard)}
			<div>
				<label for="sex">Sex</label>
				<select id="sex" name="sex" value={r.sex} onchange={show}>
					<option value="">Either</option>
					<option value="woman">A woman</option>
					<option value="man">A man</option>
				</select>
			</div>
			<div>
				<label for="age">Age</label>
				<select id="age" name="age" value={r.age} onchange={show}>
					<option value="">Any that fits</option>
					<option value="young">Under 25</option>
					<option value="adult">25 to 44</option>
					<option value="older">45 and over</option>
				</select>
			</div>
		{/if}
	</div>
	<p class="muted summary">{r.summary}</p>

	<LevelButtons advances={r.advances} min={r.least} campaign={r.person} onset={setLevel} />
	<input type="hidden" name="advances" value={r.advances} bind:this={level} />
	{#if data.idea}<input type="hidden" name="idea" value={data.idea} />{/if}
	{#if printed}
		<p class="muted">
			With no more Advances than this it is just as the bestiary has it. Give it one or more to make
			it its own.
		</p>
	{/if}

	<div class="roll">
		<fieldset>
			<legend>Keep while rolling again</legend>
			{#each locks as l (l.id)}
				<label class="check">
					<input
						type="checkbox"
						name="keep"
						value={l.id}
						checked={r.keep.includes(l.id)}
						onchange={show}
					/>
					{l.label}
				</label>
			{/each}
		</fieldset>
		<div class="seed">
			<label for="seed">Seed</label>
			<input id="seed" name="seed" value={r.seed} maxlength="100" autocomplete="off" />
		</div>
		<button class="secondary" type="submit">Show this seed</button>
		<button type="submit" name="roll" value="1">Roll again</button>
	</div>
</form>

<section class="card sheet" aria-live="polite">
	<h2>{data.name}</h2>
	{#if data.idea}<p>{data.idea}</p>{/if}
	{#if data.background || data.concept}
		<p class="muted">
			{data.concept}
			{#if data.background}Background: {data.background}.{/if}
		</p>
	{/if}
	{#each data.block.lines as line (line.key)}<p><Rich text={line.text} /></p>{/each}
	<form method="POST" action="?/save&{data.query}" class="save">
		{#if data.players.length}
			<label for="owner">For</label>
			<select id="owner" name="owner">
				{#each data.players as p (p.id)}
					<option value={p.id} selected={p.id === data.user?.id}>{p.name}</option>
				{/each}
			</select>
		{/if}
		<button type="submit">Save to the roster</button>
	</form>
</section>

<style>
	.card {
		margin-bottom: 1rem;
	}
	.idea {
		margin: 0.2rem 0 0.5rem;
	}
	.ask {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.ask input {
		flex: 1 1 260px;
		width: auto;
	}
	.ask button {
		margin: 0;
	}
	.fields {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
		gap: 0 0.8rem;
	}
	.fields label {
		margin-top: 0;
	}
	.fields > div {
		margin-bottom: 0.6rem;
	}
	.summary {
		margin: 0.2rem 0 0.6rem;
	}
	.roll {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
		align-items: end;
		margin-top: 0.8rem;
	}
	.roll button {
		margin: 0;
	}
	fieldset {
		flex: 1 1 100%;
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem 1.1rem;
		border: 0;
		margin: 0;
		padding: 0;
	}
	legend {
		padding: 0;
		font-weight: 600;
		font-size: 0.9rem;
	}
	.check {
		margin: 0;
		font-weight: 400;
	}
	.seed {
		flex: 1 1 200px;
	}
	.seed label {
		margin-top: 0;
	}
	.sheet h2 {
		margin: 0;
	}
	.sheet p {
		margin: 0.4rem 0;
	}
	.save {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-top: 1rem;
	}
	.save label,
	.save button {
		margin: 0;
	}
	.save select {
		width: auto;
	}
</style>
