<script lang="ts">
	import {
		cannotReload,
		cardText,
		FAULT_NAMES,
		gearName,
		gunTrouble,
		kindsFor,
		loadedIn,
		magsFor,
		roundsKept,
		roundsText,
		plateName,
		sameLoad,
		signedNumber,
		startOfTurn,
		traitPenalty,
		wearNow,
		type BennyUse,
		type Gun,
		type GunState,
		type PlayerRequest,
		type SeenMine
	} from '@sw-char/engine';
	import { resolve } from '$app/paths';

	/** A player's own character in the fight, and what the player may do with it. */
	let {
		m,
		ask,
		busy,
		problem
	}: {
		m: SeenMine;
		/** Whether it was done. */
		ask: (what: PlayerRequest) => Promise<boolean>;
		busy: boolean;
		problem: string;
	} = $props();
	const s = $derived(m.state);
	const p = $derived(m.profile);
	const guns = $derived(p.gear.guns.map((g) => ({ g, has: loadedIn(s, g), mags: magsFor(s, g) })));
	const stopped = $derived(cannotReload(s));

	/** The kinds of loose round that would go into a gun or a magazine as it is now. */
	const fits = (g: Gun, now: GunState) =>
		kindsFor(s, g).filter(
			(k) => s.ammo[k] !== 0 && !(now.loaded >= g.capacity && k === (now.ammo ?? g.ammo))
		);
	const withKind = (g: Gun, k: string) =>
		kindsFor(s, g).length > 1 ? `, ${k === g.ammo ? 'ordinary' : k}` : '';

	/** Open while a Benny is being spent, so that no single tap spends one. */
	let spending = $state(false);
	let why = $state('');
	const USES: Record<Exclude<BennyUse, 'story'>, string> = {
		shaken: 'Stop being Shaken',
		card: 'Draw a new Action Card',
		power: 'Regain 5 Power Points'
	};
	async function spend(what: PlayerRequest) {
		if (!(await ask(what))) return;
		spending = false;
		why = '';
	}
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
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	{#if m.uses.length}
		<div class="do">
			<button
				type="button"
				class="secondary"
				aria-expanded={spending}
				onclick={() => (spending = !spending)}
			>
				{spending ? 'Keep the Benny' : 'Spend a Benny'}
			</button>
		</div>
		{#if spending}
			<div class="do spend">
				{#each m.uses as use (use)}
					{#if use !== 'story'}
						<button type="button" disabled={busy} onclick={() => spend({ do: 'benny', on: use })}>
							{USES[use]}
						</button>
					{/if}
				{/each}
				<form
					onsubmit={(e) => {
						e.preventDefault();
						if (why.trim()) spend({ do: 'benny', on: 'story', why });
					}}
				>
					<input
						bind:value={why}
						maxlength="200"
						placeholder="something else"
						aria-label="What the Benny is for"
					/>
					<button type="submit" disabled={busy || !why.trim()}>Spend it</button>
				</form>
			</div>
		{/if}
	{/if}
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
					<div class="row">
						<span class="grow">{g.name}{has.ammo ? `, ${has.ammo}` : ''}</span>
						<strong class={{ empty: !has.loaded }}>{has.loaded} / {g.capacity}</strong>
					</div>
					{#if gunTrouble(s, g)}
						<p class="warn">{gunTrouble(s, g)}</p>
					{:else}
						<div class="do">
							{#each fits(g, has) as k (k)}
								<button
									type="button"
									class="secondary"
									disabled={busy || Boolean(stopped)}
									aria-label="{g.mag ? 'Fill' : 'Reload'} {g.name} from loose rounds{withKind(
										g,
										k
									)}"
									onclick={() => ask({ do: 'reload', gun: g.key, kind: k })}
								>
									{g.mag ? 'Fill from loose' : 'Reload'}{withKind(g, k)}
								</button>
							{/each}
						</div>
					{/if}
					{#each mags as x, i (i)}
						<div class="row mag">
							<span class="grow">
								Magazine {i + 1}{x.ammo ? `, ${x.ammo}` : ''}: <strong>{x.loaded}</strong>
							</span>
							{#if !gunTrouble(s, g) && !sameLoad(x, has)}
								<button
									type="button"
									class="secondary"
									disabled={busy || Boolean(stopped)}
									aria-label="Put magazine {i + 1} in {g.name}"
									onclick={() => ask({ do: 'swap', gun: g.key, mag: i })}
								>
									Put in the gun
								</button>
							{/if}
							{#each fits(g, x) as k (k)}
								<button
									type="button"
									class="secondary"
									disabled={busy || Boolean(stopped)}
									aria-label="Fill magazine {i + 1} of {g.name}{withKind(g, k)}"
									onclick={() => ask({ do: 'fill', gun: g.key, mag: i, kind: k })}
								>
									Fill{withKind(g, k)}
								</button>
							{/each}
						</div>
					{/each}
				</li>
			{/each}
		</ul>
		<p class="muted">
			{stopped ??
				'Tell the GM: changing magazines takes an action, and so does each loose round (SWADE p. 105).'}
		</p>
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
		padding: 0.4rem 0;
		border-top: 1px solid var(--rule);
	}
	.row,
	.do {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.75rem;
		align-items: center;
	}
	.do {
		margin-top: 0.4rem;
	}
	.mag {
		margin-top: 0.4rem;
		padding-left: 1rem;
	}
	.grow {
		flex: 1 1 9rem;
	}
	button {
		margin: 0;
		min-height: 2.5rem;
	}
	.spend {
		padding: 0.6rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
	}
	.spend form {
		display: flex;
		flex: 1 1 16rem;
		gap: 0.4rem;
	}
	.spend input {
		flex: 1 1 8rem;
		min-width: 0;
	}
	.guns strong {
		white-space: nowrap;
	}
	.warn,
	.empty {
		color: var(--accent);
		font-weight: 600;
	}
</style>
