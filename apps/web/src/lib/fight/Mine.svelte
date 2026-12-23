<script lang="ts">
	import {
		cardText,
		FAULT_NAMES,
		gearName,
		loadedIn,
		magsFor,
		magsText,
		roundsKept,
		roundsText,
		plateName,
		signedNumber,
		startOfTurn,
		traitPenalty,
		wearNow,
		type SeenMine
	} from '@sw-char/engine';
	import { resolve } from '$app/paths';

	/** A player's own character in the fight, to read: the GM keeps track of it. */
	let { m }: { m: SeenMine } = $props();
	const s = $derived(m.state);
	const p = $derived(m.profile);
	const guns = $derived(p.gear.guns.map((g) => ({ g, has: loadedIn(s, g), mags: magsFor(s, g) })));
</script>

<section class="card" aria-label="{m.name}, your character">
	<div class="head">
		<h2>{m.name}</h2>
		<a href={resolve('/characters/[id]/sheet', { id: m.characterId })} target="_blank">Sheet</a>
	</div>
	<dl>
		<div>
			<dt>Wounds</dt>
			<dd>{s.wounds} / {p.maxWounds}</dd>
		</div>
		<div>
			<dt>Fatigue</dt>
			<dd>{s.fatigue}</dd>
		</div>
		<div>
			<dt>Bennies</dt>
			<dd>{s.bennies}</dd>
		</div>
		{#if s.conviction}<div>
				<dt>Conviction</dt>
				<dd>{s.conviction}</dd>
			</div>{/if}
		{#if p.powerPoints}
			<div>
				<dt>Power Points</dt>
				<dd>{s.powerPoints} / {p.powerPoints}</dd>
			</div>
		{/if}
		<div>
			<dt>Pace</dt>
			<dd>{p.pace}</dd>
		</div>
		<div>
			<dt>Parry</dt>
			<dd>{p.parry}</dd>
		</div>
		<div>
			<dt>Toughness</dt>
			<dd>{p.toughness}</dd>
		</div>
	</dl>
	{#each startOfTurn(s) as x (x)}<p class="warn">{x}</p>{/each}
	{#if traitPenalty(s, p)}
		<p class="warn">
			Trait rolls {signedNumber(traitPenalty(s, p))} for Wounds, Fatigue and distraction.
		</p>
	{/if}
	{#if s.injuries.length}
		<p><strong>Injuries:</strong> {s.injuries.map((x) => x.name).join('; ')}</p>
	{/if}
	{#if s.conditions.length}
		<p>
			<strong>Also:</strong>
			{s.conditions
				.map((x) =>
					x.turns ? `${x.name} (${x.turns} ${x.turns === 1 ? 'turn' : 'turns'})` : x.name
				)
				.join('; ')}
		</p>
	{/if}
	{#each m.spare as card (card)}
		<p><strong>Tactician:</strong> you have the {cardText(card)} to give to an allied Extra.</p>
	{/each}
	{#if p.gear.guns.length}
		<ul class="guns">
			{#each guns as { g, has, mags } (g.key)}
				<li>
					<span>
						{g.name}{has.ammo ? `, ${has.ammo}` : ''}
						{#if mags.length}<span class="muted mags">{magsText(mags)}</span>{/if}
					</span>
					<strong class={{ empty: !has.loaded }}>{has.loaded} / {g.capacity}</strong>
				</li>
			{/each}
		</ul>
	{/if}
	{#each roundsKept(s, p) as r (r.kind)}<p>{roundsText(r)}</p>{/each}
	{#each Object.entries(s.faults) as [k, x] (k)}
		<p class="warn">{gearName(k)}: {FAULT_NAMES[x]}</p>
	{/each}
	{#each s.plates as k (k)}<p class="warn">{plateName(k)} ruined</p>{/each}
	{#if p.gear.wear.some((w) => wearNow(s, w))}
		<p class="muted">
			Wear: {p.gear.wear
				.filter((w) => wearNow(s, w))
				.map((w) => `${w.name} ${wearNow(s, w)}`)
				.join(', ')}
		</p>
	{/if}
</section>

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin: 0;
		font-size: 1.2rem;
	}
	p {
		margin: 0.5rem 0 0;
	}
	ul {
		list-style: none;
		padding: 0;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 1rem;
	}
	dl {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(5rem, 1fr));
		gap: 0.5rem 0.75rem;
		margin: 0.75rem 0 0;
	}
	dt {
		font-size: 0.85rem;
		color: var(--muted);
	}
	dd {
		margin: 0;
		font-size: 1.15rem;
		font-weight: 700;
	}
	.guns {
		margin-top: 0.75rem;
	}
	.guns li {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.25rem 0;
		border-top: 1px solid var(--rule);
	}
	.guns strong {
		white-space: nowrap;
	}
	.mags {
		display: block;
	}
	.warn,
	.empty {
		color: var(--accent);
		font-weight: 600;
	}
</style>
