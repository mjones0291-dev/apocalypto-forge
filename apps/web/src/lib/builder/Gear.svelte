<script lang="ts">
	import {
		armorKey,
		burdenText,
		isAdvanced,
		partOfAnother,
		stack,
		usualTop,
		wornPieces,
		type BurdenItem,
		type Layer
	} from '@sw-char/engine';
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
	type Ref = (typeof b.doc.worn.armor)[number];
	const burden = $derived(b.ev.burden);
	const top = $derived(usualTop(b.snap.worn, b.rules));
	const parts = $derived(partOfAnother(b.snap.worn, b.rules));
	const isWorn = (id: string) => b.doc.worn.armor.includes(id);
	const coversOf = (ref: Ref): readonly string[] =>
		typeof ref === 'string' ? (b.rules.get('armor', ref)?.covers ?? []) : ref.covers;
	const layerOf = (ref: Ref): Layer => (top.includes(armorKey(ref)) ? 'top' : 'base');
	/** Worn over the same part of the body, in the same layer: only one of the two would count. */
	const inTheWay = (ref: Ref, layer: Layer) =>
		b.doc.worn.armor.filter(
			(x) =>
				armorKey(x) !== armorKey(ref) &&
				layerOf(x) === layer &&
				!parts.has(armorKey(x)) &&
				!(typeof ref === 'string' && b.rules.get('armor', ref)?.includes?.includes(armorKey(x))) &&
				coversOf(x).some((c) => coversOf(ref).includes(c))
		);
	/** Wear it in this layer, in place of whatever it cannot go with; or take it off. */
	function wear(ref: Ref, layer: Layer | '') {
		const key = armorKey(ref);
		const off = new Set([key, ...(layer ? inTheWay(ref, layer).map(armorKey) : [])]);
		const over = top.filter((k) => !off.has(k));
		const at = b.doc.worn.armor.findIndex((x) => armorKey(x) === key);
		const armor = b.doc.worn.armor.filter((x) => !off.has(armorKey(x)));
		// A piece that only changes layers keeps its place in the list.
		if (layer) armor.splice(at < 0 ? armor.length : Math.min(at, armor.length), 0, ref);
		b.doc.worn.armor = armor;
		b.doc.worn.top = layer === 'top' ? [...over, key] : over;
	}
	const worn = $derived(b.doc.worn.armor.filter((x) => !parts.has(armorKey(x))));
	const PLACE_NAMES = { head: 'Head', torso: 'Torso', arms: 'Arms', legs: 'Legs' } as const;
	/** What each part of the body has on it, and what that comes to. */
	const places = $derived(
		(['head', 'torso', 'arms', 'legs'] as const).map((place) => {
			const here = wornPieces(b.snap.worn, b.rules)
				.map((p) => p.piece)
				.filter((p) => p.covers.includes(place));
			const layers = stack(here);
			return {
				name: PLACE_NAMES[place],
				layers: layers.map((l) => `${l.piece.name} +${l.adds}`),
				total: layers.reduce((n, l) => n + l.adds, 0)
			};
		})
	);
	const natural = $derived(b.ev.derived.armor - (places[1]?.total ?? 0));

	const PLACES = ['torso', 'arms', 'legs', 'head'] as const;
	let piece = $state({
		name: '',
		armor: 1,
		covers: ['torso'] as (typeof PLACES)[number][],
		minStr: '',
		weight: undefined as number | undefined
	});
	/** Armor the lists do not have, in the GM's numbers. */
	function addPiece(e: SubmitEvent) {
		e.preventDefault();
		const name = piece.name.trim();
		const covers = PLACES.filter((p) => piece.covers.includes(p));
		if (!name || !covers.length) return;
		const armor = Math.min(30, Math.max(0, Math.trunc(piece.armor) || 0));
		const free = !inTheWay({ name, armor, covers }, 'base').length;
		wear(
			{
				name,
				armor,
				covers,
				...(piece.minStr ? { minStr: piece.minStr } : {}),
				...(piece.weight ? { weight: Math.min(1000, Math.max(0, piece.weight)) } : {})
			},
			free ? 'base' : 'top'
		);
		piece.name = '';
	}
	function setShield(id: string) {
		if (id) b.doc.worn.shield = id;
		else delete b.doc.worn.shield;
	}
	/** Section 13's prices for ordinary goods, and SWADE's list of them. */
	const goods = $derived.by(() => {
		const all = [...b.rules.all('gear')].sort(byName);
		const groups = [...new Set(all.map((g) => g.group ?? 'Other'))].sort();
		return groups.map((name) => ({ name, of: all.filter((g) => (g.group ?? 'Other') === name) }));
	});
	let find = $state('');
	const shown = $derived(
		goods.flatMap(({ name, of }) => {
			const words = find.trim().toLowerCase();
			const here = of.filter(
				(g) => !words || `${name} ${g.name} ${g.summary}`.toLowerCase().includes(words)
			);
			return here.length ? [{ name, of: here }] : [];
		})
	);
	let many = $state(1);
	const money = (n: number) =>
		n % 1 ? (n < 1 ? `${Math.round(n * 100)}¢` : `$${n.toFixed(2)}`) : `$${n}`;
	const buy = (name: string) => {
		const n = Math.min(1000, Math.max(1, Math.trunc(many) || 1));
		// Rounds are listed by their number already: twice "20 rounds of 9mm" is 40.
		add(
			n === 1
				? name
				: /^\d+ /.test(name)
					? name.replace(/^\d+/, (x) => String(Number(x) * n))
					: `${n} × ${name}`
		);
		many = 1;
	};

	/** What the player says of an entry: its weight, or where it is. */
	const said = (item: string) => b.doc.carry?.find((c) => c.item === item);
	function say(item: string, what: { weight?: number; left?: boolean }) {
		const next = { ...said(item), item, ...what };
		if (next.weight === undefined) delete next.weight;
		if (next.left === undefined) delete next.left;
		const rest = (b.doc.carry ?? []).filter((c) => c.item !== item);
		const list = next.weight === undefined && next.left === undefined ? rest : [...rest, next];
		if (list.length) b.doc.carry = list;
		else delete b.doc.carry;
	}
	function setWeight(item: string, text: string) {
		const n = Number(text);
		say(item, {
			weight: text.trim() === '' || Number.isNaN(n) ? undefined : Math.min(10000, Math.max(0, n))
		});
	}
	function drop(i: number) {
		const [item] = b.doc.gear.splice(i, 1);
		if (item && !b.doc.gear.includes(item)) say(item, { weight: undefined, left: undefined });
	}
	/** An entry is on the character unless it is left behind; a horse is not unless they say so. */
	function setCarried(item: string, on: boolean) {
		say(item, { left: undefined });
		const free = b.ev.burden.gear.find((g) => g.name === item)?.free;
		const usual = !free || free === 'worn' || free === 'powered';
		if (on !== usual) say(item, { left: !on });
	}
	const FREE = {
		left: 'left behind',
		mount: 'not on them',
		powered: 'bears itself while it has power',
		worn: 'counted as worn'
	} as const;
	const weightText = (i: BurdenItem) =>
		i.free
			? FREE[i.free]
			: i.weight === undefined
				? 'weight?'
				: `${i.weight}${i.partly ? '+' : ''} lb`;
	const LEVELS = {
		light: 'within the limit',
		encumbered: 'Encumbered',
		heavy: 'three times the limit',
		over: 'too much to carry'
	} as const;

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
		the prices below are those of Sections 8 and 13.
	</p>
{/if}

<section class="burden" aria-label="Load">
	<strong class={{ problem: burden.level !== 'light' }}>
		Load {burden.carried} lb of {burden.limit}: {LEVELS[burden.level]}
	</strong>
	{#if burden.unknown}
		<span class="muted">
			{burden.unknown}
			{burden.unknown === 1 ? 'entry has' : 'entries have'} something with no listed weight; say what
			it weighs below.
		</span>
	{/if}
	{#each burdenText(burden) as text, i (i)}<p class="problem">{text}</p>{/each}
</section>

<h3>Worn armor</h3>
<p class="muted">
	One base layer and one top layer count on each part of the body: the better in full and half of
	the lesser. The heavier of the two then needs Strength one die type higher. A vest with its plate
	is one piece.
</p>
{#each worn as a (armorKey(a))}
	{const info = $derived(typeof a === 'string' ? b.rules.get('armor', a) : a)}
	{const need = $derived(burden.needs.find((n) => n.name === info?.name))}
	{#if info}
		<div class="row">
			<span class="grow">
				{info.name}
				<span class="muted">
					+{info.armor}
					{info.covers.join(', ')}{need
						? `, Min Str ${need.minStr}${need.layered ? ` (${info.minStr}, raised by the second layer)` : ''}`
						: ''}{info.weight ? `, ${info.weight} lb` : ''}
				</span>
			</span>
			<select
				aria-label="{info.name}: which layer"
				value={layerOf(a)}
				onchange={(e) => wear(a, e.currentTarget.value as Layer)}
			>
				<option value="base">Base layer</option>
				<option value="top">Top layer</option>
			</select>
			<button
				class="link"
				type="button"
				aria-label="Take off {info.name}"
				onclick={() => wear(a, '')}
			>
				Take off
			</button>
		</div>
	{/if}
{:else}
	<p class="muted">None.</p>
{/each}
{#if worn.length || natural}
	<ul class="places">
		{#each places as p (p.name)}
			<li>
				<strong>{p.name} +{p.total + natural}</strong>
				{#if p.layers.length > 1 || natural}
					<span class="muted">
						{[...p.layers, ...(natural ? [`natural +${natural}`] : [])].join(', ')}
					</span>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
{#if burden.needs.length}
	<p class="muted">
		For Minimum Strength, {b.doc.name || 'this character'} counts as Strength {burden.bears}{burden
			.weak.length
			? ''
			: ', enough for all of it'}.
	</p>
{/if}
<div class="add">
	{#each ['base', 'top'] as const as layer (layer)}
		<select
			aria-label="Put on as the {layer} layer"
			value=""
			onchange={(e) => {
				if (e.currentTarget.value) wear(e.currentTarget.value, layer);
				e.currentTarget.value = '';
			}}
		>
			<option value="">Put on as the {layer} layer…</option>
			{#each armor.filter((a) => !isWorn(a.id)) as a (a.id)}
				{const instead = $derived(inTheWay(a.id, layer))}
				<option value={a.id}>
					{a.name}: +{a.armor}
					{a.covers.join(', ')}{a.cost ? `, ${money(a.cost)}` : ''}{a.access === 'gm'
						? ' (ask the GM)'
						: ''}{instead.length
						? `; in place of ${instead.map((x) => (typeof x === 'string' ? b.rules.name('armor', x) : x.name)).join(', ')}`
						: ''}
				</option>
			{/each}
		</select>
	{/each}
</div>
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
		<select aria-label="Its Minimum Strength" bind:value={piece.minStr}>
			<option value="">No Min Str</option>
			{#each [4, 6, 8, 10, 12] as d (d)}<option value="d{d}">Min Str d{d}</option>{/each}
		</select>
		<input
			class="num"
			type="number"
			min="0"
			max="1000"
			step="any"
			aria-label="Its weight in pounds"
			placeholder="lb"
			bind:value={piece.weight}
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
	{#each shields as s (s.id)}<option value={s.id}>
			{s.name} (Parry +{s.parry}{s.minStr ? `, Min Str ${s.minStr}` : ''}{s.weight
				? `, ${s.weight} lb`
				: ''}{s.cost ? `, ${money(s.cost)}` : ''})
		</option>{/each}
</select>

<h3>Everything carried</h3>
{#each b.doc.gear as g, i (i)}
	{const item = $derived(burden.gear[i] ?? { name: g })}
	<div class="row">
		<span class="grow">{g} <span class="muted">{weightText(item)}</span></span>
		<label class="check">
			<input
				type="checkbox"
				aria-label="Carried: {g}"
				checked={!item.free || item.free === 'worn' || item.free === 'powered'}
				onchange={(e) => setCarried(g, e.currentTarget.checked)}
			/>
			carried
		</label>
		<input
			class="num"
			type="number"
			min="0"
			max="10000"
			step="any"
			aria-label="Weight of {g}, in pounds"
			placeholder="lb"
			title="All of it, in pounds; blank for the listed weight"
			value={said(g)?.weight ?? ''}
			onchange={(e) => setWeight(g, e.currentTarget.value)}
		/>
		<button class="link" type="button" aria-label="Remove {g}" onclick={() => drop(i)}>
			Remove
		</button>
	</div>
{:else}
	<p class="muted">Nothing listed.</p>
{/each}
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
					{w.name}{w.damage === 'none' ? '' : `: ${w.damage}`}{w.cost
						? `, ${money(w.cost)}`
						: ''}{typeof w.weight === 'number' ? `, ${w.weight} lb` : ''}
				</option>
			{/each}
		</optgroup>
	{/each}
</select>

<h3>Common gear</h3>
<p class="muted">
	SWADE's list and Section 13's, at Commonwealth prices: C common, U uncommon, S scarce, R rare, VR
	very rare (Section 13).
</p>
<div class="add">
	<input
		class="grow"
		type="search"
		aria-label="Find gear"
		placeholder="Find gear"
		bind:value={find}
	/>
	<label class="check">
		How many
		<input class="num" type="number" min="1" max="1000" bind:value={many} />
	</label>
</div>
{#each shown as group (group.name)}
	<details open={!!find.trim()}>
		<summary>{group.name} <span class="muted">({group.of.length})</span></summary>
		{#each group.of as g (g.id)}
			<div class="row">
				<span class="grow">
					{g.name}
					<span class="muted">
						{g.cost ? money(g.cost) : 'no price'}{g.availability
							? ` ${g.availability}`
							: ''}{g.weight === undefined ? '' : `, ${g.weight} lb`}. {g.summary}
					</span>
				</span>
				<button class="link" type="button" aria-label="Add {g.name}" onclick={() => buy(g.name)}>
					Add
				</button>
			</div>
		{/each}
	</details>
{:else}
	<p class="muted">Nothing by that name.</p>
{/each}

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
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem 0.8rem;
		align-items: center;
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--rule);
	}
	.row .grow {
		flex: 1 1 14rem;
	}
	.row select {
		width: auto;
	}
	.add select {
		flex: 1 1 14rem;
		min-width: 0;
		max-width: 100%;
	}
	.row .num {
		width: 5rem;
	}
	.burden {
		margin: 0.5rem 0 1rem;
	}
	p.problem {
		border-left: 3px solid var(--warn);
		padding: 0.2rem 0.8rem;
		margin: 0.4rem 0;
	}
	.places {
		list-style: none;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem 1.2rem;
	}
	.own {
		margin: 0.5rem 0;
	}
	details {
		margin: 0.3rem 0;
	}
	summary {
		cursor: pointer;
	}
</style>
