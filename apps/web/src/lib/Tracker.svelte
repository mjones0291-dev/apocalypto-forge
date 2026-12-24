<script lang="ts" module>
	import type { PlayState, StatePatch } from '@sw-char/engine';
	/**
	 * A change worked out from the state as it is when its turn comes, so two quick clicks count
	 * as two. `cost` is how many actions it takes in a fight.
	 */
	export type Change = (
		work: (s: PlayState) => StatePatch,
		cost?: (s: PlayState) => number
	) => void;
</script>

<script lang="ts">
	import {
		FAULT_NAMES,
		FLAG_NAMES,
		gearName,
		plateName,
		wornName,
		FLAGS,
		addMag,
		dropMag,
		fillMag,
		fire,
		healedTo,
		kindsFor,
		loadAll,
		loadedIn,
		magsFor,
		moveGun,
		reload,
		roundsKept,
		roundsText,
		setMag,
		swapMag,
		signedNumber,
		startOfTurn,
		strayGear,
		traitPenalty,
		wearNow,
		type Flag,
		type Gun,
		type GunState,
		type PlayProfile
	} from '@sw-char/engine';

	/** Everything play keeps about one character or combatant, with the means to change it. */
	let {
		profile: p,
		state: s,
		change,
		disabled = false
	}: { profile: PlayProfile; state: PlayState; change: Change; disabled?: boolean } = $props();

	type Counter = 'wounds' | 'fatigue' | 'bennies' | 'conviction' | 'powerPoints';
	const add = (key: Counter, n: number) =>
		change((x) => {
			const to = Math.max(0, x[key] + n);
			return key === 'wounds' && n < 0 ? healedTo(x, to) : ({ [key]: to } as StatePatch);
		});
	const toggle = (f: Flag) => change((x) => ({ [f]: !x[f] }));

	const penalty = $derived(traitPenalty(s, p));
	const first = $derived(startOfTurn(s));
	const stray = $derived(strayGear(s, p));
	/** An Extra has no Wounds to count: it is Shaken or it is out. */
	const flags = $derived(FLAGS.filter((f) => p.wildCard || f !== 'bleedingOut'));

	let points = $state(1);
	let shots = $state<Record<string, number>>({});

	const kinds = (g: Gun) => kindsFor(s, g);
	const suggested = $derived(
		[...new Set(p.gear.guns.flatMap((g) => [g.ammo, `silver ${g.ammo}`]))].filter(
			(k) => s.ammo[k] === undefined
		)
	);
	let kind = $state('');
	let rounds = $state<number | null>(null);
	function addRounds(e: SubmitEvent) {
		e.preventDefault();
		const [k, n] = [kind.trim(), rounds];
		if (!k || n === null) return;
		change(() => ({ ammo: { [k]: n } }));
		kind = '';
		rounds = null;
	}

	const id = $props.id();
	let words = $state('');
	let turns = $state<number | null>(null);
	let which = $state<'conditions' | 'injuries'>('conditions');
	function addWords(e: SubmitEvent) {
		e.preventDefault();
		const [name, n, list] = [words.trim(), turns, which];
		if (!name) return;
		change((x) => ({ [list]: [...x[list], n ? { name, turns: n } : { name }] }));
		words = '';
		turns = null;
	}
	const drop = (list: 'conditions' | 'injuries', i: number) =>
		change((x) => ({ [list]: x[list].filter((_, j) => j !== i) }));

	/** A whole number typed in a box, or nothing if it is not one. */
	const typed = (e: Event, max: number) => {
		const v = (e.currentTarget as HTMLInputElement).value;
		const n = Number(v);
		return v !== '' && Number.isInteger(n) && n >= 0 && n <= max ? n : undefined;
	};

	const giveGun = (from: string, to: string) =>
		change((x) =>
			moveGun(
				x,
				from,
				p.gear.guns.find((g) => g.key === to)
			)
		);
	function moveWear(from: string, to: string) {
		change((x) => ({ wear: { [from]: null, ...(to ? { [to]: x.wear[from]! } : {}) } }));
	}
</script>

{#snippet counter(key: Counter, label: string, max?: number, more = false)}
	<div class="counter">
		<span class="label">{label}</span>
		<span class="step">
			<button
				type="button"
				class="secondary"
				disabled={disabled || s[key] === 0}
				aria-label="{label}, one less"
				onclick={() => add(key, -1)}
			>
				−
			</button>
			<output aria-label={label}>{s[key]}{max === undefined ? '' : ` / ${max}`}</output>
			<button
				type="button"
				class="secondary"
				disabled={disabled || (max !== undefined && s[key] >= max && !more)}
				aria-label="{label}, one more"
				onclick={() => add(key, 1)}
			>
				+
			</button>
		</span>
	</div>
{/snippet}

{#snippet gun(g: Gun, now: GunState)}
	<div class="line gun">
		<span class="grow">
			{g.name}{#if now.ammo}<span class="muted">, {now.ammo}</span>{/if}
		</span>
		<output class={{ empty: now.loaded === 0 }} aria-label="{g.name}, loaded">
			{now.loaded} / {g.capacity}
		</output>
		<input
			type="number"
			min="1"
			max={g.capacity}
			value={shots[g.key] ?? 1}
			oninput={(e) => (shots[g.key] = typed(e, 9999) ?? 1)}
			{disabled}
			aria-label="Rounds to fire, {g.name}"
		/>
		<button
			type="button"
			class="secondary"
			disabled={disabled || now.loaded === 0}
			onclick={() => change((x) => fire(x, g, shots[g.key] ?? 1))}
		>
			Fire
		</button>
		{#each kinds(g) as k (k)}
			<button
				type="button"
				class="secondary"
				disabled={disabled ||
					s.ammo[k] === 0 ||
					(now.loaded >= g.capacity && k === (now.ammo ?? g.ammo))}
				onclick={() =>
					change(
						(x) => reload(x, g, k),
						(x) => loadAll(x, g, { do: 'reload', kind: k })
					)}
			>
				{g.mag ? 'Fill from loose' : 'Reload'}{kinds(g).length > 1
					? `, ${k === g.ammo ? 'ordinary' : k}`
					: ''}
			</button>
		{/each}
		{#if g.mag}
			<button
				type="button"
				class="secondary"
				disabled={disabled || magsFor(s, g).length >= 50}
				onclick={() => change((x) => addMag(x, g))}
			>
				Add a {g.slow ? 'cylinder' : 'magazine'}
			</button>
		{/if}
	</div>
	{#each magsFor(s, g) as m, i (i)}
		<div class="line mag">
			<label class="grow" for="{id}-m-{g.key}-{i}">
				{g.slow ? 'Cylinder' : 'Magazine'}
				{i + 1}{#if m.ammo}<span class="muted">, {m.ammo}</span>{/if}
			</label>
			<input
				id="{id}-m-{g.key}-{i}"
				type="number"
				min="0"
				max={g.capacity}
				value={m.loaded}
				{disabled}
				onchange={(e) => {
					const v = typed(e, g.capacity);
					if (v !== undefined) change((x) => setMag(x, g, i, v));
				}}
			/>
			<span>/ {g.capacity}</span>
			<button
				type="button"
				class="secondary"
				{disabled}
				onclick={() =>
					change(
						(x) => swapMag(x, g, i),
						(x) => loadAll(x, g, { do: 'swap', mag: i })
					)}
			>
				Put in the gun
			</button>
			{#each kinds(g) as k (k)}
				<button
					type="button"
					class="secondary"
					disabled={disabled ||
						s.ammo[k] === 0 ||
						(m.loaded >= g.capacity && k === (m.ammo ?? g.ammo))}
					onclick={() =>
						change(
							(x) => fillMag(x, g, i, k),
							(x) => loadAll(x, g, { do: 'fill', mag: i, kind: k })
						)}
				>
					Fill{kinds(g).length > 1 ? `, ${k === g.ammo ? 'ordinary' : k}` : ''}
				</button>
			{/each}
			<button
				type="button"
				class="link"
				{disabled}
				aria-label="Remove magazine {i + 1} of {g.name}"
				onclick={() => change((x) => dropMag(x, g, i))}
			>
				Remove
			</button>
		</div>
	{/each}
{/snippet}

<div class="tracker">
	{#if first.length}
		<ul class="first">
			{#each first as f (f)}<li>{f}</li>{/each}
		</ul>
	{/if}

	<div class="counters">
		{#if p.maxWounds}{@render counter('wounds', 'Wounds', p.maxWounds, !s.incapacitated)}{/if}
		{@render counter('fatigue', 'Fatigue', 3)}
		{#if p.wildCard}
			{@render counter('bennies', 'Bennies')}
			{@render counter('conviction', 'Conviction')}
		{/if}
		{#if p.powerPoints}
			<div class="counter">
				<span class="label">Power Points</span>
				<span class="step">
					<output aria-label="Power Points">{s.powerPoints} / {p.powerPoints}</output>
					<input
						type="number"
						min="1"
						max="99"
						bind:value={points}
						{disabled}
						aria-label="How many Power Points"
					/>
					<button
						type="button"
						class="secondary"
						disabled={disabled || !(points > 0)}
						onclick={() => add('powerPoints', -points)}
					>
						Spend
					</button>
					<button
						type="button"
						class="secondary"
						disabled={disabled || !(points > 0)}
						onclick={() =>
							change((x) => ({ powerPoints: Math.min(p.powerPoints, x.powerPoints + points) }))}
					>
						Regain
					</button>
				</span>
			</div>
		{/if}
	</div>

	<div class="flags">
		{#each flags as f (f)}
			<button type="button" aria-pressed={s[f]} {disabled} onclick={() => toggle(f)}>
				{FLAG_NAMES[f]}
			</button>
		{/each}
	</div>
	{#if penalty}
		<p class="penalty">Trait rolls {signedNumber(penalty)} for Wounds, Fatigue and distraction.</p>
	{/if}

	{#each ['injuries', 'conditions'] as const as list (list)}
		{#if s[list].length}
			<div>
				<strong>{list === 'injuries' ? 'Injuries' : 'Conditions'}</strong>
				{#each s[list] as c, i (i)}
					<div class="line lasting">
						<span class="grow">
							{c.name}{c.turns ? ` (${c.turns} ${c.turns === 1 ? 'turn' : 'turns'})` : ''}
						</span>
						<button
							type="button"
							class="secondary"
							{disabled}
							aria-label="Remove {c.name}"
							onclick={() => drop(list, i)}
						>
							Remove
						</button>
					</div>
				{/each}
				{#if list === 'injuries'}
					<p class="muted">
						Those that last a day or until healed go by themselves with the last Wound.
					</p>
				{/if}
			</div>
		{/if}
	{/each}
	<form class="line" onsubmit={addWords}>
		<select bind:value={which} {disabled} aria-label="What to add">
			<option value="conditions">Condition</option>
			<option value="injuries">Injury</option>
		</select>
		<input
			class="grow"
			bind:value={words}
			{disabled}
			maxlength="120"
			placeholder={which === 'injuries' ? 'Head: hideous scar' : 'boost Fighting, on fire…'}
			aria-label="Condition or injury"
		/>
		{#if which === 'conditions'}
			<input
				type="number"
				min="1"
				max="999"
				bind:value={turns}
				{disabled}
				placeholder="turns"
				aria-label="For how many of its turns, if it ends"
			/>
		{/if}
		<button type="submit" class="secondary" disabled={disabled || !words.trim()}>Add</button>
	</form>

	{#if p.gear.guns.length}
		<h3>Guns</h3>
		{#each p.gear.guns as g (g.key)}{@render gun(g, loadedIn(s, g))}{/each}
		{#each roundsKept(s, p) as r (r.kind)}<p class="rounds">{roundsText(r)}</p>{/each}
	{/if}

	{#each Object.entries(s.faults) as [k, x] (k)}
		<p>
			<strong>{gearName(k)}</strong> is {FAULT_NAMES[x]}.
			<button
				type="button"
				class="link"
				{disabled}
				onclick={() => change(() => ({ faults: { [k]: null } }))}
			>
				Back in use
			</button>
		</p>
	{/each}
	{#each s.plates as k (k)}
		<p>
			<strong>{plateName(k)}</strong> is ruined.
			<button
				type="button"
				class="link"
				{disabled}
				onclick={() => change((x) => ({ plates: x.plates.filter((o) => o !== k) }))}
			>
				Replaced
			</button>
		</p>
	{/each}

	{#if p.gear.guns.length || Object.keys(s.ammo).length}
		<details>
			<summary>
				Loose rounds
				<span class="muted">
					{Object.entries(s.ammo)
						.map(([k, n]) => `· ${n} ${k}`)
						.join(' ') || '· not counted, so a gun or a magazine fills freely'}
				</span>
			</summary>
			{#each Object.entries(s.ammo) as [k, n] (k)}
				<div class="line">
					<label class="grow" for="{id}-{k}">{k}</label>
					<input
						id="{id}-{k}"
						type="number"
						min="0"
						max="99999"
						value={n}
						{disabled}
						onchange={(e) => {
							const v = typed(e, 99999);
							if (v !== undefined) change(() => ({ ammo: { [k]: v } }));
						}}
					/>
					<button
						type="button"
						class="link"
						{disabled}
						onclick={() => change(() => ({ ammo: { [k]: null } }))}
					>
						Stop counting
					</button>
				</div>
			{/each}
			<form class="line" onsubmit={addRounds}>
				<input
					class="grow"
					bind:value={kind}
					list="{id}-kinds"
					maxlength="120"
					placeholder="5.56mm, silver 9mm…"
					{disabled}
					aria-label="Kind of round"
				/>
				<datalist id="{id}-kinds">
					{#each suggested as k (k)}<option value={k}></option>{/each}
				</datalist>
				<input
					type="number"
					min="0"
					max="99999"
					bind:value={rounds}
					{disabled}
					placeholder="how many"
					aria-label="How many loose rounds"
				/>
				<button
					type="submit"
					class="secondary"
					disabled={disabled || !kind.trim() || rounds === null}
				>
					Count these
				</button>
			</form>
		</details>
	{/if}

	{#if p.gear.wear.length}
		<details>
			<summary>
				Wear
				<span class="muted">
					{p.gear.wear
						.filter((w) => wearNow(s, w))
						.map((w) => `· ${w.name} ${wearNow(s, w)}`)
						.join(' ')}
				</span>
			</summary>
			{#each p.gear.wear as w (w.key)}
				<div class="line">
					<label class="grow" for="{id}-w-{w.key}">{w.name}</label>
					<input
						id="{id}-w-{w.key}"
						type="number"
						min="0"
						max="10"
						value={wearNow(s, w) ?? ''}
						{disabled}
						onchange={(e) => {
							const v = typed(e, 10);
							if (v !== undefined) change(() => ({ wear: { [w.key]: v } }));
						}}
					/>
				</div>
			{/each}
			<p class="muted">Using an item is −1 at Wear 6 and −2 at 8; at 10 it does not work.</p>
		</details>
	{/if}

	{#if stray.guns.length || stray.wear.length}
		<h3>No longer on the gear list</h3>
		{#each stray.guns as k (k)}
			<div class="line">
				<label class="grow" for="{id}-g-{k}">
					{k.split('|').at(-1)}: {[s.guns[k], ...(s.mags[k] ?? [])]
						.flatMap((m) => (m ? [m.loaded] : []))
						.join(', ')} loaded
				</label>
				<select
					id="{id}-g-{k}"
					{disabled}
					onchange={(e) => giveGun(k, e.currentTarget.value)}
					value=""
				>
					<option value="" disabled>This is now…</option>
					{#each p.gear.guns as g (g.key)}<option value={g.key}>{g.name}</option>{/each}
				</select>
				<button type="button" class="link" {disabled} onclick={() => giveGun(k, '')}>Drop</button>
			</div>
		{/each}
		{#each stray.wear as k (k)}
			<div class="line">
				<label class="grow" for="{id}-s-{k}">{wornName(k)}: Wear {s.wear[k]}</label>
				<select
					id="{id}-s-{k}"
					{disabled}
					onchange={(e) => moveWear(k, e.currentTarget.value)}
					value=""
				>
					<option value="" disabled>This is now…</option>
					{#each p.gear.wear as w (w.key)}<option value={w.key}>{w.name}</option>{/each}
				</select>
				<button type="button" class="link" {disabled} onclick={() => moveWear(k, '')}>Drop</button>
			</div>
		{/each}
	{/if}
</div>

<style>
	.tracker > * + * {
		margin-top: 0.75rem;
	}
	h3 {
		margin-bottom: 0;
		font-size: 1rem;
	}
	h3 + .line {
		margin-top: 0.25rem;
	}
	p {
		margin-bottom: 0;
	}
	.first {
		margin: 0;
		padding: 0.5rem 0.75rem 0.5rem 1.75rem;
		border: 1px solid var(--warn);
		border-radius: var(--radius);
	}
	.counters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem 1.5rem;
	}
	.label {
		display: block;
		font-weight: 600;
		font-size: 0.85rem;
	}
	.step,
	.line {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
	}
	.lasting {
		margin-top: 0.4rem;
	}
	.mag {
		padding-left: 1rem;
	}
	.line + .line {
		margin-top: 0.4rem;
	}
	.grow {
		flex: 1 1 9rem;
		margin: 0;
	}
	.line select {
		width: auto;
	}
	.tracker input[type='number'] {
		width: 4.75rem;
	}
	output {
		min-width: 3rem;
		text-align: center;
		font-weight: 700;
		white-space: nowrap;
	}
	.empty,
	.penalty {
		color: var(--accent);
		font-weight: 600;
	}
	.tracker button {
		margin: 0;
	}
	.tracker button:not(.link) {
		padding: 0.35rem 0.7rem;
		min-height: 2.25rem;
	}
	.flags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}
	.flags button {
		background: transparent;
		color: var(--ink);
		border: 1px solid var(--rule);
		font-weight: 400;
	}
	.flags button[aria-pressed='true'] {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--accent-ink);
		font-weight: 600;
	}
	summary {
		cursor: pointer;
	}
	details .line {
		margin-top: 0.4rem;
	}
</style>
