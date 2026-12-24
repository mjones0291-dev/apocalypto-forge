<script lang="ts">
	import {
		cannotAct,
		loadLeft,
		MOST_ACTIONS,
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
		type Load,
		type PlayerRequest,
		type SeenCombatant,
		type SeenMine,
		type SeenTry
	} from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import Cast from './Cast.svelte';
	import Other from './Other.svelte';
	import Strike from './Strike.svelte';

	/** A player's own character in the fight, and what the player may do with it. */
	let {
		m,
		round,
		targets,
		ask,
		busy,
		problem
	}: {
		m: SeenMine;
		/** 0 before the first deal, when there is time for anything. */
		round: number;
		/** Everyone else they can see, foes first. */
		targets: SeenCombatant[];
		/** Whether it was done. */
		ask: (what: PlayerRequest) => Promise<boolean>;
		busy: boolean;
		problem: string;
	} = $props();
	const s = $derived(m.state);
	const p = $derived(m.profile);
	const guns = $derived(p.gear.guns.map((g) => ({ g, has: loadedIn(s, g), mags: magsFor(s, g) })));
	/** Why nothing that takes an action can be done now. The server has the last word. */
	const stopped = $derived(
		cannotAct(s) ??
			(!round
				? undefined
				: m.turn === 'ended'
					? 'You have ended your turn.'
					: !m.acts
						? 'That takes an action, so it waits for your turn.'
						: m.acts.spent >= m.acts.of
							? 'You have used all your actions.'
							: undefined)
	);
	/** How many more actions it takes, when that is not one. */
	const work = (g: Gun, l: Load) => {
		const left = round ? loadLeft(m.loading, g, l) : 1;
		return left > 1 ? ` (${left} actions)` : '';
	};

	/** The kinds of loose round that would go into a gun or a magazine as it is now. */
	const fits = (g: Gun, now: GunState) =>
		kindsFor(s, g).filter(
			(k) => s.ammo[k] !== 0 && !(now.loaded >= g.capacity && k === (now.ammo ?? g.ammo))
		);
	const withKind = (g: Gun, k: string) =>
		kindsFor(s, g).length > 1 ? `, ${k === g.ammo ? 'ordinary' : k}` : '';

	/** What the turn is used for. */
	type Tab = 'attack' | 'power' | 'other';
	let tab = $state<Tab>('attack');
	const tabs = $derived<[Tab, string][]>([
		['attack', 'Attack'],
		...(m.caster?.powers.length ? [['power', 'Power'] as [Tab, string]] : []),
		['other', 'Test, Support, more']
	]);
	/** Nothing of theirs is on the table, waiting for them or for the GM. */
	const clear = $derived(!m.roll && !m.attack?.roll && !m.attack?.wait);
	const fresh = $derived(m.turn === 'now' && !m.acts?.spent);
	/** Whose hold it breaks; empty for a net, a power and the like. */
	let from = $state('');
	const TRIES: Partial<Record<SeenTry['as'], string>> = {
		bleeding: 'fight for life, Bleeding Out',
		unstun: 'recover from being Stunned',
		unshake: 'shake it off',
		regenerate: 'regenerate',
		free: 'break free',
		unjam: 'clear the jam in',
		patch: 'mend for now'
	};
	const attempt = (t: SeenTry) =>
		ask({
			do: 'try',
			as: t.as as Extract<PlayerRequest, { do: 'try' }>['as'],
			...(t.gear ? { gear: t.gear } : {}),
			...(t.as === 'free' && targets.some((o) => o.id === from) ? { from } : {})
		});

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
	{#if m.hold && m.turn !== 'now'}
		<div class="acts">
			<p><strong>You are on Hold.</strong></p>
			<div class="do">
				<button type="button" disabled={busy} onclick={() => ask({ do: 'go' })}>Act now</button>
			</div>
			<p class="muted">
				To break in on somebody, tell the GM first: it takes Athletics against theirs, and the turn
				is lost if you fail (SWADE p. 102).
			</p>
		</div>
	{/if}
	{#if m.tries.length && clear}
		<div class="acts" role="group" aria-label="What you can try to get over">
			{#each m.tries as t (t.as + (t.gear ?? ''))}
				<div class="do">
					{#if t.as === 'free'}
						<label class="move">
							Held by
							<select bind:value={from}>
								<option value="">something else</option>
								{#each targets as o (o.id)}<option value={o.id}>{o.name}</option>{/each}
							</select>
						</label>
					{/if}
					<button
						type="button"
						disabled={busy || (!t.free && Boolean(stopped))}
						onclick={() => attempt(t)}
					>
						Roll {t.trait} to {TRIES[t.as]}{t.name ? ` ${t.name}` : ''}
					</button>
					<span class="muted">{t.free ? 'Free, once a turn.' : 'Takes an action.'}</span>
				</div>
			{/each}
		</div>
	{/if}
	{#if m.acts && !cannotAct(s)}
		{@const a = m.acts}
		<div class="acts">
			<p><strong>Actions this turn: {a.spent} of {a.of} used.</strong></p>
			{#if a.fixed}
				<p class="muted">You have rolled, so only the GM can change how many you take.</p>
			{:else}
				<div class="do" role="group" aria-label="How many actions you take this turn">
					{#each Array.from({ length: MOST_ACTIONS }, (_, i) => i + 1) as n (n)}
						<button
							type="button"
							class={{ secondary: n !== a.of }}
							aria-pressed={n === a.of}
							disabled={busy || n < a.spent}
							onclick={() => n !== a.of && ask({ do: 'declare', n })}
						>
							{['One', 'Two, −2', 'Three, −4'][n - 1]}
						</button>
					{/each}
				</div>
				<p class="muted">Choose before you roll. The penalty is on every action.</p>
			{/if}
			<label class="move">
				This turn you
				<select
					value={a.move ?? 'no'}
					disabled={busy}
					onchange={async (e) => {
						const box = e.currentTarget;
						await ask({ do: 'move', how: box.value as 'no' | 'moved' | 'ran' });
						// Refused, it goes back to how it is.
						box.value = m.acts?.move ?? 'no';
					}}
				>
					<option value="no">have not moved</option>
					<option value="moved">moved</option>
					<option value="ran">ran, −2 on what you do</option>
				</select>
			</label>
			<div class="do">
				<button
					type="button"
					class="secondary"
					disabled={busy || Boolean(stopped)}
					onclick={() => ask({ do: 'act', on: 'draw' })}
				>
					Draw a weapon fast
				</button>
				<button
					type="button"
					class="secondary"
					disabled={busy || Boolean(stopped)}
					onclick={() => ask({ do: 'act', on: 'other' })}
				>
					Something else
				</button>
			</div>
			<p class="muted">Each of these uses one action. Tell the GM what you do.</p>
			{#if fresh}
				<div class="do">
					<button
						type="button"
						class="secondary"
						disabled={busy}
						onclick={() => ask({ do: 'hold' })}
					>
						Go on Hold
					</button>
					<button
						type="button"
						class="secondary"
						disabled={busy || a.move === 'ran'}
						onclick={() => ask({ do: 'posture', how: 'defend' })}
					>
						Defend, +4 Parry
					</button>
					<button
						type="button"
						class="secondary"
						disabled={busy || Boolean(a.move)}
						onclick={() => ask({ do: 'posture', how: 'aim' })}
					>
						Aim
					</button>
				</div>
				<p class="muted">Defending and Aiming take the whole turn.</p>
			{/if}
			{#each m.posture as p (p)}
				<p>
					<strong>
						{p === 'defend'
							? 'You are Defending: +4 Parry until your next turn.'
							: 'You are Aiming: it helps if you shoot first thing in your next turn.'}
					</strong>
				</p>
			{/each}
		</div>
	{/if}
	{#if round && !cannotAct(s) && clear}
		{#if stopped}
			<!-- An attack that an Edge gives costs no action. -->
			<Strike {m} {targets} {stopped} {ask} {busy} />
		{:else}
			<div class="do" role="group" aria-label="What you do">
				{#each tabs as [k, name] (k)}
					<button
						type="button"
						class={{ secondary: tab !== k }}
						aria-pressed={tab === k}
						onclick={() => (tab = k)}
					>
						{name}
					</button>
				{/each}
			</div>
			{#if tab === 'power' && m.caster}
				<Cast {m} magic={m.caster} {targets} {ask} {busy} />
			{:else if tab === 'other'}
				<Other {m} {targets} {ask} {busy} />
			{:else}
				<Strike {m} {targets} {stopped} {ask} {busy} />
			{/if}
		{/if}
	{/if}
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
							{#each g.slow && round ? [] : fits(g, has) as k (k)}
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
									{g.mag ? 'Fill from loose' : 'Reload'}{withKind(g, k)}{work(g, {
										do: 'reload',
										kind: k
									})}
								</button>
							{/each}
						</div>
					{/if}
					{#each mags as x, i (i)}
						<div class="row mag">
							<span class="grow">
								{g.slow ? 'Cylinder' : 'Magazine'}
								{i + 1}{x.ammo ? `, ${x.ammo}` : ''}: <strong>{x.loaded}</strong>
							</span>
							{#if !gunTrouble(s, g) && !sameLoad(x, has)}
								<button
									type="button"
									class="secondary"
									disabled={busy || Boolean(stopped)}
									aria-label="Put magazine {i + 1} in {g.name}"
									onclick={() => ask({ do: 'swap', gun: g.key, mag: i })}
								>
									Put in the gun{work(g, { do: 'swap', mag: i })}
								</button>
							{/if}
							{#each g.slow && round ? [] : fits(g, x) as k (k)}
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
				(round
					? 'Changing magazines takes an action, and so does each loose round (SWADE p. 105). On the run it takes an Agility roll as well.'
					: 'Until the first round, loading takes no actions.')}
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
	.acts {
		margin-top: 0.75rem;
		padding: 0.6rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
	}
	.acts p {
		margin: 0.3rem 0 0;
	}
	.move {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.6rem;
		align-items: center;
		margin: 0.5rem 0 0;
	}
	.move select {
		width: auto;
		font-weight: 400;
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
