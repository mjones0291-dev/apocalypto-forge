<script lang="ts">
	import { isAdvanced } from '@sw-char/engine';
	import type { EditSession } from './session.svelte.ts';

	let { b }: { b: EditSession } = $props();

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
	// A bayonet is listed once: fixed to a rifle, it is found with it.
	const listed = $derived(
		b.rules
			.all('weapon')
			.filter((w) => w.id !== 'bayonet-fixed')
			.sort(byName)
	);
	/** Section 5: Republic and Coral Phoenix weapons are given in play, so only the GM adds them. */
	const weapons = $derived([
		{ name: 'For sale', of: listed.filter((w) => w.cost) },
		{ name: 'No listed price: ask the GM', of: listed.filter((w) => w.cost === undefined) },
		{
			name: 'Not sold: found, captured or issued',
			of: listed.filter((w) => w.cost === null && !isAdvanced(w))
		},
		...(b.gm ? [{ name: 'Republic and Coral Phoenix', of: listed.filter(isAdvanced) }] : [])
	]);
	const isWorn = (id: string) => b.doc.worn.armor.includes(id);
	const toggle = (id: string) =>
		(b.doc.worn.armor = isWorn(id)
			? b.doc.worn.armor.filter((x) => x !== id)
			: [...b.doc.worn.armor, id]);
	const custom = $derived(b.doc.worn.armor.filter((x) => typeof x !== 'string'));

	const PLACES = ['torso', 'arms', 'legs', 'head'] as const;
	let piece = $state({ name: '', armor: 1, covers: ['torso'] as (typeof PLACES)[number][] });
	/** Armor the lists do not have, in the GM's numbers. */
	function addPiece(e: SubmitEvent) {
		e.preventDefault();
		const name = piece.name.trim();
		const covers = PLACES.filter((p) => piece.covers.includes(p));
		if (!name || !covers.length) return;
		const armor = Math.min(30, Math.max(0, Math.trunc(piece.armor) || 0));
		b.doc.worn.armor.push({ name, armor, covers });
		piece.name = '';
	}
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
</script>

<h2>Gear</h2>
{#if !b.loose}
	<p>
		A new character has the background's kit, ${b.rules.setting('startingSilver', 250)} in silver and
		Wear
		{b.rules.setting('startingWear', 2)} on what they carry (Section 5). Keep your own count of the silver:
		the prices below are Section 8's.
	</p>
{/if}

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
{#each custom as a, i (i)}
	<p>
		Also worn: {a.name} (+{a.armor}
		{a.covers.join(', ')})
		<button
			class="link"
			type="button"
			aria-label="Take off {a.name}"
			onclick={() => (b.doc.worn.armor = b.doc.worn.armor.filter((x) => x !== a))}
		>
			Remove
		</button>
	</p>
{/each}
{#if b.gm}
	<form class="add own" onsubmit={addPiece}>
		<input
			class="grow"
			aria-label="Armor the lists do not have"
			placeholder="Armor the lists do not have"
			maxlength="80"
			bind:value={piece.name}
		/>
		<input
			class="num"
			type="number"
			min="0"
			max="30"
			aria-label="Its Armor"
			bind:value={piece.armor}
		/>
		{#each PLACES as p (p)}
			<label class="check">
				<input type="checkbox" value={p} bind:group={piece.covers} />
				{p}
			</label>
		{/each}
		<button class="secondary" type="submit" disabled={!piece.name.trim() || !piece.covers.length}>
			Wear it
		</button>
	</form>
{/if}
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
	<input
		class="grow"
		aria-label="Add an item"
		placeholder="Add an item"
		maxlength="300"
		bind:value={line}
	/>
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
	{#each weapons as group (group.name)}
		<optgroup label={group.name}>
			{#each group.of as w (w.id)}
				<option value={w.name}>
					{w.name}{w.damage === 'none' ? '' : `: ${w.damage}`}{w.cost ? `, $${w.cost}` : ''}
				</option>
			{/each}
		</optgroup>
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

<label for="notes">
	{b.loose ? 'Notes, for the GM only' : 'Notes (the player and the GM both see these)'}
</label>
<textarea
	id="notes"
	rows="4"
	maxlength="10000"
	value={b.doc.notes ?? ''}
	oninput={(e) => b.put('notes', e.currentTarget.value)}></textarea>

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
	.own {
		margin: 0.5rem 0;
	}
</style>
