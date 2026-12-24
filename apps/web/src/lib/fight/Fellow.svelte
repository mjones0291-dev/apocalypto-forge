<script lang="ts">
	import {
		cardText,
		formatTrait,
		gunTrouble,
		loadedIn,
		magsFor,
		plusses,
		signed,
		type SeenMine
	} from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import Marks from './Marks.svelte';
	import Numbers from './Numbers.svelte';
	import Stores from './Stores.svelte';
	import { SHOT } from './words.ts';

	/** Another of the party: all there is to know, and nothing to press. */
	let { m, sheet }: { m: SeenMine; /** The viewer may open its sheet. */ sheet: boolean } =
		$props();
	const s = $derived(m.state);
	const p = $derived(m.profile);
	const a = $derived(m.attack);
	const r = $derived(m.roll);
	const minus = (n: number) => String(n).replace('-', '−');
	const POSTURES = { defend: 'Defending, +4 Parry', aim: 'Aiming' };
	const turn = $derived(
		[
			...(m.acts
				? [
						`${m.acts.spent} of ${m.acts.of} actions used`,
						...(m.acts.move ? [m.acts.move === 'ran' ? 'ran' : 'moved'] : [])
					]
				: []),
			...(m.turn === 'ended' ? ['turn ended'] : []),
			...(m.hold ? ['on Hold'] : []),
			...m.posture.map((x) => POSTURES[x])
		].join('; ')
	);
</script>

<section class="card" aria-label="{m.name}, of your party">
	<div class="head">
		<h3>{m.name}</h3>
		{#if sheet}
			<a href={resolve('/characters/[id]/sheet', { id: m.characterId })} target="_blank">Sheet</a>
		{/if}
	</div>
	<Numbers {m} />
	{#if turn}<p><strong>This turn:</strong> {turn}.</p>{/if}
	{#if a}
		<p>
			<strong>Attacked with {a.arm}{a.crit ? ': a Critical Failure' : ''}.</strong>
			<span class="muted">{a.dice}.</span>
			{#each a.shots as x, i (i)}
				{x.to}: {x.how === 'clear'
					? ''
					: `${minus(x.total)}${x.plus ? ` with ${signed(x.plus)}` : ''}, `}{SHOT[
					x.how
				]}{x.damage === undefined ? '' : `, ${x.damage} damage`}.
			{/each}
		</p>
	{/if}
	{#if r}
		<p>
			<strong>
				{r.trait}
				{r.text}: {minus(r.total)}{r.tn === 4 ? '' : ` against ${r.tn}`}{r.crit
					? ', a Critical Failure'
					: ''}.
			</strong>
			<span class="muted">{r.dice}{r.plus ? `, ${signed(r.plus)}` : ''}.</span>
		</p>
	{/if}
	{#each r ? [] : m.owed as o, i (i)}
		<p class="warn">
			Has to roll {o.trait}{o.plus ? ` ${signed(o.plus)}` : ''} against {o.tn}: {o.text}.
		</p>
	{/each}
	{#each m.hits as h, i (i)}
		<p class="warn">
			Hit: {h.damage} damage, {h.wounds}
			{h.wounds === 1 ? 'Wound' : 'Wounds'}{h.soaked ? `, ${h.soaked} Soaked` : ''}.
		</p>
	{/each}
	<Marks {m} />
	{#each m.spare as card (card)}
		<p><strong>Tactician:</strong> has the {cardText(card)} to give to an allied Extra.</p>
	{/each}
	<details>
		<summary>Weapons, rounds, Traits{m.caster?.powers.length ? ', powers' : ''}</summary>
		{#if m.arms.length}
			<ul>
				{#each m.arms as w (w.key)}
					<li>
						<strong>{w.name}</strong>: {formatTrait(w.die)}{w.penalties.length
							? ` ${signed(plusses(w.penalties))}`
							: ''}, damage {w.damage}{w.ap ? `, AP ${w.ap}` : ''}{w.range
							? `, range ${w.range}`
							: ''}{w.rof > 1 ? `, Rate of Fire ${w.rof}` : ''}
						{#if w.notes}<span class="muted">{w.notes}</span>{/if}
					</li>
				{/each}
			</ul>
		{/if}
		{#if p.gear.guns.length}
			<ul>
				{#each p.gear.guns as g (g.key)}
					{@const has = loadedIn(s, g)}
					{@const mags = magsFor(s, g)}
					<li>
						{g.name}{has.ammo ? `, ${has.ammo}` : ''}:
						<strong>{has.loaded} / {g.capacity}</strong>
						{#if mags.length}
							<span class="muted">
								{g.slow ? 'Cylinders' : 'Magazines'}: {mags
									.map((x) => `${x.loaded}${x.ammo ? ` ${x.ammo}` : ''}`)
									.join(', ')}
							</span>
						{/if}
						{#if gunTrouble(s, g)}<span class="warn">{gunTrouble(s, g)}</span>{/if}
					</li>
				{/each}
			</ul>
		{/if}
		<Stores {m} />
		{#if m.traits.length}
			<p>
				<strong>Traits:</strong>
				{m.traits
					.filter((t) => !t.untrained)
					.map((t) => `${t.name} ${formatTrait(t.die)}`)
					.join(', ')}
			</p>
		{/if}
		{#if m.caster?.powers.length}
			<p>
				<strong>Powers:</strong>
				{m.caster.powers.map((x) => `${x.name} (${x.pp})`).join(', ')}
			</p>
		{/if}
	</details>
</section>

<style>
	section {
		margin-bottom: 1rem;
	}
	h3 {
		margin: 0;
		font-size: 1.1rem;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 1rem;
	}
	p {
		margin: 0.5rem 0 0;
	}
	summary {
		margin-top: 0.6rem;
		cursor: pointer;
	}
	ul {
		list-style: none;
		margin: 0.4rem 0 0;
		padding: 0;
	}
	li {
		padding: 0.25rem 0;
		border-top: 1px solid var(--rule);
	}
	.warn {
		color: var(--accent);
		font-weight: 600;
	}
</style>
