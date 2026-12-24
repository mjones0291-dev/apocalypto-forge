<script lang="ts">
	import {
		formatTrait,
		leastCost,
		POWERS,
		readDamage,
		signed,
		type Caster,
		type PlayerRequest,
		type SeenCombatant,
		type SeenMine
	} from '@sw-char/engine';
	import { untrack } from 'svelte';
	import Panel from './Panel.svelte';
	import { COVER, PARTS, type Part } from './words.ts';

	/** A player's own power: what it costs, and whom it is on. */
	let {
		m,
		magic,
		targets,
		ask,
		busy
	}: {
		m: SeenMine;
		magic: Caster;
		/** Everyone else they can see, foes first. */
		targets: SeenCombatant[];
		ask: (what: PlayerRequest) => Promise<boolean>;
		busy: boolean;
	} = $props();

	let powerId = $state('');
	const power = $derived(magic.powers.find((p) => p.id === powerId) ?? magic.powers[0]);
	const rule = $derived(power ? POWERS[power.id] : undefined);
	const damages = $derived(rule?.damage ? [rule.damage, ...Object.keys(rule.more ?? {})] : []);
	let chosen = $state('');
	const damage = $derived(damages.includes(chosen) ? chosen : damages[0]);
	type AP = 0 | 2 | 4 | 6;
	let ap = $state<AP>(0);
	const least = $derived(power ? leastCost(power, damage, damage ? ap : 0) : 0);
	/** What they add for modifiers the app does not know. */
	let more = $state(0);
	const cost = $derived(least + Math.max(0, Math.floor(more || 0)));
	const short = $derived(Math.max(0, cost - m.state.powerPoints));
	let place = $state(0);
	let military = $state(false);

	let aim = $state('');
	const foe = $derived(targets.find((t) => t.id === aim) ?? targets[0]);
	let cover = $state(0);
	let called = $state<'' | Part>('');
	const own = (p?: { range: string }) => p?.range === 'Self';
	// The first power on the list is picked without a press.
	let on = $state<string[]>(untrack(() => (own(magic.powers[0]) ? [m.id] : [])));
	let note = $state('');
	/** Without whoever has left since. */
	const under = $derived(on.filter((id) => id === m.id || targets.some((t) => t.id === id)));

	function pick(id: string) {
		powerId = id;
		[chosen, ap, more, note, called] = ['', 0, 0, '', ''];
		on = own(power) ? [m.id] : [];
	}
	async function cast() {
		if (!power) return;
		const done = await ask({
			do: 'cast',
			power: power.id,
			cost,
			place,
			military,
			...(damage
				? { on: foe ? [foe.id] : [], damage, ap, cover, ...(called ? { called } : {}) }
				: { on: [...under], note })
		});
		if (done) pick(power.id);
	}
	const points = (n: number) => `${n} Power ${n === 1 ? 'Point' : 'Points'}`;
</script>

{#if power}
	<Panel label="Use a power with {m.name}">
		<label class="wide">
			Power
			<select value={power.id} onchange={(e) => pick(e.currentTarget.value)}>
				{#each magic.powers as p (p.id)}
					<option value={p.id}>{p.name}: {p.pp} PP, {p.range}, {p.duration}</option>
				{/each}
			</select>
		</label>
		{#if power.summary}<p class="muted">{power.summary}</p>{/if}
		{#if damage}
			<label>
				Damage
				<select value={damage} onchange={(e) => (chosen = e.currentTarget.value)}>
					{#each damages as d (d)}
						<option value={d}>{d}{rule?.more?.[d] ? `, +${rule.more[d]} PP` : ''}</option>
					{/each}
				</select>
			</label>
			<label>
				Armor Piercing
				<select bind:value={ap}>
					{#each [0, 2, 4, 6] as const as n (n)}
						<option value={n}>{n ? `AP ${n}, +${n / 2} PP` : 'None'}</option>
					{/each}
				</select>
			</label>
			<div class="aim">
				<select aria-label="Target" value={foe?.id} onchange={(e) => (aim = e.currentTarget.value)}>
					{#each targets as t (t.id)}
						<option value={t.id}>{t.name}{t.down ? ' (down)' : ''}</option>
					{/each}
				</select>
				<select aria-label="Cover" bind:value={cover}>
					{#each COVER as [n, name] (n)}<option value={n}>{name}</option>{/each}
				</select>
				<select aria-label="Called Shot" bind:value={called}>
					<option value="">No Called Shot</option>
					{#each PARTS as [k, name] (k)}<option value={k}>{name}</option>{/each}
				</select>
			</div>
		{:else}
			<div class="ticks" role="group" aria-label="On whom">
				<strong>On</strong>
				<label class="tick"><input type="checkbox" bind:group={on} value={m.id} /> {m.name}</label>
				{#each targets as t (t.id)}
					<label class="tick">
						<input type="checkbox" bind:group={on} value={t.id} />
						{t.name}
					</label>
				{/each}
			</div>
			{#if !under.length}<p class="muted">Nobody is ticked, so nobody will be affected.</p>{/if}
			{#if !rule?.effect}
				<label class="wide">
					Doing what
					<input
						bind:value={note}
						maxlength="60"
						placeholder="if it needs saying, such as the Trait it raises"
					/>
				</label>
			{/if}
		{/if}
		{#if magic.places.length > 1}
			<label>
				Where you are
				<select bind:value={place}>
					{#each magic.places as p, i (i)}
						<option value={i}>{p.place}{p.modifier ? `, ${signed(p.modifier)}` : ''}</option>
					{/each}
				</select>
			</label>
		{/if}
		{#if magic.military}
			<label class="tick">
				<input type="checkbox" bind:checked={military} />
				A military system close by, {signed(magic.military)}
			</label>
		{/if}
		<label>
			Extra Power Points for other modifiers
			<input type="number" class="num" min="0" max="30" bind:value={more} />
		</label>
		{#if short}
			<p class="warn">
				You are {short} short: −{short}, and a failure is a Critical Failure (SWADE p. 151).
			</p>
		{/if}
		<button type="button" disabled={busy || (Boolean(damage) && !foe)} onclick={cast}>
			Use {power.name}
		</button>
		<span class="muted">
			{points(cost)} of {m.state.powerPoints}, or 1 if it fails. {magic.untrained
				? 'Untrained, −2.'
				: `Your die is ${formatTrait(magic.die)}.`}
		</span>
		{#if damage && readDamage(damage).template}
			<p class="muted">Aim at one. The GM says who else is caught.</p>
		{/if}
	</Panel>
{/if}
