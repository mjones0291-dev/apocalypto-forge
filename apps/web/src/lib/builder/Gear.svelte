<script lang="ts">
	import type { Builder } from './builder.svelte.ts';

	let { b }: { b: Builder } = $props();

	const byName = (x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name);
	const armor = $derived(
		b.rules
			.all('armor')
			.filter((a) => a.parry === undefined)
			.sort(byName)
	);
	const shields = $derived(
		b.rules
			.all('armor')
			.filter((a) => a.parry !== undefined)
			.sort(byName)
	);
	/** Section 5: Republic and Coral Phoenix weapons are given in play, never bought. */
	const weapons = $derived(
		b.rules
			.all('weapon')
			.filter((w) => w.cost)
			.sort(byName)
	);
	const isWorn = (id: string) => b.doc.worn.armor.includes(id);
	const toggle = (id: string) =>
		(b.doc.worn.armor = isWorn(id)
			? b.doc.worn.armor.filter((x) => x !== id)
			: [...b.doc.worn.armor, id]);
	const custom = $derived(b.doc.worn.armor.filter((x) => typeof x !== 'string'));
	function setShield(id: string) {
		if (id) b.doc.worn.shield = id;
		else delete b.doc.worn.shield;
	}
	let line = $state('');
	function add(text: string) {
		const t = text.trim().slice(0, 300);
		if (t) b.doc.gear.push(t);
	}
	const known = $derived(b.ev.derived.arcane?.powers ?? []);
	function setNote(id: string, text: string) {
		const notes = { ...(b.doc.powerNotes ?? {}) };
		if (text) notes[id] = text;
		else delete notes[id];
		if (Object.keys(notes).length) b.doc.powerNotes = notes;
		else delete b.doc.powerNotes;
	}
	function setNotes(text: string) {
		if (text) b.doc.notes = text;
		else delete b.doc.notes;
	}
</script>

<h2>Gear</h2>
<p>
	A new character has the background's kit, ${b.rules.setting('startingSilver', 250)} in silver and Wear
	{b.rules.setting('startingWear', 2)} on what they carry (Section 5). Keep your own count of the silver:
	the prices below are Section 8's.
</p>

<h3>Worn armor</h3>
<p class="muted">Only this counts toward Toughness.</p>
<div class="armor">
	{#each armor as a (a.id)}
		<label>
			<input type="checkbox" checked={isWorn(a.id)} onchange={() => toggle(a.id)} />
			<span>
				{a.name}
				<span class="muted">+{a.armor} {a.covers.join(', ')}{a.cost ? `, $${a.cost}` : ''}</span>
				{#if a.access === 'gm'}<span class="tag gm">Ask the GM</span>{/if}
			</span>
		</label>
	{/each}
</div>
{#each custom as a, i (i)}<p>Also worn: {a.name} (+{a.armor})</p>{/each}
<label for="shield">Shield</label>
<select
	id="shield"
	value={b.doc.worn.shield ?? ''}
	onchange={(e) => setShield(e.currentTarget.value)}
>
	<option value="">None</option>
	{#each shields as s (s.id)}<option value={s.id}>{s.name} (Parry +{s.parry})</option>{/each}
</select>

<h3>Everything carried</h3>
<ul>
	{#each b.doc.gear as g, i (i)}
		<li>
			{g}
			<button
				class="link"
				type="button"
				aria-label="Remove {g}"
				onclick={() => b.doc.gear.splice(i, 1)}
			>
				Remove
			</button>
		</li>
	{:else}
		<li class="muted">Nothing listed.</li>
	{/each}
</ul>
<form
	class="add"
	onsubmit={(e) => {
		e.preventDefault();
		add(line);
		line = '';
	}}
>
	<input aria-label="Add an item" placeholder="Add an item" maxlength="300" bind:value={line} />
	<button class="secondary" type="submit">Add</button>
</form>
<label for="weapon">Or add a weapon from Section 8's list</label>
<select
	id="weapon"
	value=""
	onchange={(e) => {
		add(e.currentTarget.value);
		e.currentTarget.value = '';
	}}
>
	<option value="">Choose a weapon…</option>
	{#each weapons as w (w.id)}
		<option value={w.name}>{w.name}: {w.damage}, ${w.cost}</option>
	{/each}
</select>

{#if known.length}
	<h3>How the powers look</h3>
	{#each known as id (id)}
		<label for="note-{id}">{b.rules.name('power', id)}</label>
		<input
			id="note-{id}"
			maxlength="200"
			placeholder="Its trapping, such as a faint blue glow"
			value={b.doc.powerNotes?.[id] ?? ''}
			oninput={(e) => setNote(id, e.currentTarget.value)}
		/>
	{/each}
{/if}

<label for="notes">Notes (the player and the GM both see these)</label>
<textarea
	id="notes"
	rows="4"
	maxlength="10000"
	value={b.doc.notes ?? ''}
	oninput={(e) => setNotes(e.currentTarget.value)}></textarea>

<style>
	.armor {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		gap: 0.2rem 1rem;
	}
	.armor label {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		margin: 0;
		font-weight: 400;
	}
	ul {
		padding-left: 1.2rem;
	}
	.add {
		display: flex;
		gap: 0.5rem;
	}
	.add button {
		margin: 0;
	}
</style>
