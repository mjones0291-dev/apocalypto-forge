<script lang="ts">
	import {
		cardText,
		isJoker,
		lightName,
		signed,
		type PlayerRequest,
		type SeenAttack,
		type SeenCombatant,
		type SeenOutcome,
		type SeenMine,
		type SeenOwed,
		type SeenRoll,
		type SeenTurn
	} from '@sw-char/engine';
	import { tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import Fellow from '#lib/fight/Fellow.svelte';
	import Mine from '#lib/fight/Mine.svelte';
	import { SHOT } from '#lib/fight/words.ts';
	import Board from '#lib/map/Board.svelte';
	import type { Token } from '#lib/map/draw.ts';
	import type { Live } from '#lib/server/live.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/** Slower while there is nothing to follow. */
	const every = () => (live.view ? 2000 : 10_000);

	/** What was refused, and for whom. */
	const BAR = 'bar';
	let problem = $state({ id: '', text: '' });

	let live = $state.raw(untrack(() => data.live));
	$effect.pre(() => {
		live = data.live;
		problem = { id: '', text: '' };
	});
	const view = $derived(live.view);
	const now = $derived(view?.turns.find((t) => t.now));
	const next = $derived(view?.turns.find((t) => !t.now && t.card && !t.done && !t.hold));
	const names = (t: SeenTurn) => {
		const up = t.who.filter((c) => !c.down);
		const all = (up.length ? up : t.who).map((c) => c.name);
		return all.length > 3
			? `${all.slice(0, 2).join(', ')} and ${all.length - 2} more`
			: all.join(', ');
	};
	/** The viewer's own whose turn it is; one press ends it for all of theirs on that card. */
	const acting = $derived(view?.mine.find((m) => m.turn));
	const myTurn = $derived(Boolean(acting && acting.turn !== 'ended'));
	/** What has been done, by round, the newest first. */
	const account = $derived(
		[...new Set(view?.deeds.map((d) => d.round))].map((round) => ({
			round,
			deeds: view!.deeds.filter((d) => d.round === round)
		}))
	);

	/** Whom one of theirs could attack: foes first, and those who are down last. */
	const targets = (id: string) => {
		const all = view?.turns.flatMap((t) => t.who) ?? [];
		const side = all.find((c) => c.id === id)?.side;
		return all
			.filter((c) => c.id !== id)
			.sort(
				(a, b) =>
					Number(a.down) - Number(b.down) || Number(a.side === side) - Number(b.side === side)
			);
	};

	/** What was in the hand that was hit, by character. */
	let chosen = $state<Record<string, string>>({});
	const inHand = (id: string, o: SeenOwed) =>
		(o.things?.find((x) => x.key === chosen[id]) ?? o.things?.[0])?.key;

	/** Everyone on the map, under the names players know them by. */
	const tokens = $derived(
		(view?.map?.tokens ?? []).flatMap((t): Token[] => {
			const turn = view!.turns.find((u) => u.who.some((c) => c.id === t.id));
			const who = turn?.who.find((c) => c.id === t.id);
			return who ? [{ ...t, name: who.name, side: who.side, down: who.down, now: turn!.now }] : [];
		})
	);
	/** Distances are from their own, or from anybody when none of theirs is on the map. */
	let measured = $state<string>();
	const theirs = $derived(tokens.filter((t) => view?.mine.some((m) => m.id === t.id)));
	const from = $derived((theirs.find((t) => t.id === measured) ?? theirs[0])?.id ?? measured);
	const measure = (id: string | undefined) => {
		if (!theirs.length || theirs.some((t) => t.id === id)) measured = id;
	};

	/** Why the page may be behind, when it is. */
	let trouble = $state<'' | 'lost' | 'signed out'>('');

	// ---- acting -----------------------------------------------------------------

	let busy = $state(false);
	/** What puts dice on the table. */
	const ROLLS: PlayerRequest['do'][] = [
		...(['attack', 'cast', 'try', 'test', 'support', 'grapple', 'push', 'heal'] as const),
		...(['reload', 'swap', 'fill'] as const)
	];
	/** Goes up as something is asked and again when it is answered: a look begun before is behind. */
	let acts = 0;
	/**
	 * Do one thing with a character of one's own. The server refuses it if the character is no
	 * longer as it is on this page, so nothing happens twice if an answer is lost.
	 */
	async function ask(id: string, what: PlayerRequest): Promise<boolean> {
		if (busy) return false;
		if (data.of) {
			problem = {
				id: what.do === 'end' ? BAR : id,
				text: 'Only the player can do this. You are looking at their page.'
			};
			return false;
		}
		busy = true;
		acts++;
		// The button that ends a turn is in the bar, and so is what comes of it.
		const at = what.do === 'end' ? BAR : id;
		problem = { id: at, text: '' };
		try {
			const res = await fetch(resolve('/fight/live'), {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id, stamp: live.stamps[id], ask: what }),
				signal: AbortSignal.timeout(10_000)
			});
			const body = (await res.json().catch(() => null)) as
				Live | { message?: string; live?: Live } | null;
			if (res.ok && body && 'key' in body) {
				live = body;
				// What was rolled is at the top, and the button may have been far below it.
				if (ROLLS.includes(what.do)) void showRoll(id);
				return true;
			}
			if (res.status === 401) trouble = 'signed out';
			const said = body && !('key' in body) ? body : undefined;
			if (said?.live) live = said.live;
			problem = { id: at, text: said?.message ?? 'That did not work.' };
		} catch {
			problem = { id: at, text: 'The server did not answer. Check below whether it was done.' };
		} finally {
			acts++;
			busy = false;
		}
		return false;
	}

	async function showRoll(id: string) {
		const m = view?.mine.find((o) => o.id === id);
		if (!m?.attack && !m?.roll) return;
		await tick();
		document.getElementById(`roll-${id}`)?.scrollIntoView({ block: 'start' });
	}

	/** Ask for what has changed, for as long as anybody is looking. */
	$effect(() => {
		const { of, as } = data;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let asking = false;
		let over = false;
		async function look() {
			clearTimeout(timer);
			if (asking || over || document.visibilityState !== 'visible') return;
			asking = true;
			const before = acts;
			try {
				const query = `seen=${encodeURIComponent(live.key)}${of ? `&of=${encodeURIComponent(of)}` : ''}${as ? `&as=${encodeURIComponent(as)}` : ''}`;
				const res = await fetch(`${resolve('/fight/live')}?${query}`, {
					// Signed out, the answer is the way to the login page and not a fight.
					redirect: 'manual',
					signal: AbortSignal.timeout(10_000)
				});
				if (res.type === 'opaqueredirect' || res.status === 401) {
					trouble = 'signed out';
					return;
				}
				if (res.status === 200) {
					const body = (await res.json()) as Live;
					if (!over && before === acts) live = body;
				} else if (res.status !== 204) throw new Error(String(res.status));
				trouble = '';
			} catch {
				trouble = 'lost';
			} finally {
				asking = false;
				if (!over && trouble !== 'signed out') timer = setTimeout(look, every());
			}
		}
		untrack(() => void look());
		document.addEventListener('visibilitychange', look);
		return () => {
			over = true;
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', look);
		};
	});

	const wounds = (n: number) => `${n} ${n === 1 ? 'Wound' : 'Wounds'}`;
	const signs = (c: SeenCombatant) => [
		...(c.down && !c.signs.some((s) => s === 'Dead' || s === 'Incapacitated') ? ['Down'] : []),
		...(c.wounds ? [wounds(c.wounds)] : []),
		...(c.fatigue ? [['Fatigued', 'Exhausted', 'Spent'][c.fatigue - 1]!] : []),
		...c.signs
	];
	const numbers = (c: SeenCombatant) =>
		[
			...(c.parry ? [`Parry ${c.parry}`] : []),
			...(c.toughness ? [`Toughness ${c.toughness}`] : [])
		].join(' · ');
</script>

{#snippet outcome(o: SeenOutcome)}
	{#if o.text}<strong>{o.text}.</strong>{/if}
	{#if o.open}<span class="muted">Still being worked out.</span>{/if}
{/snippet}

{#snippet rolled(m: SeenMine, r: SeenRoll)}
	<div class="hit">
		<p>
			<strong>
				{m.name}, {r.trait}
				{r.text}: {String(r.total).replace('-', '−')}{r.tn === 4 ? '' : ` against ${r.tn}`},
				{r.crit
					? 'a Critical Failure'
					: r.raises < 0
						? 'a failure'
						: r.raises
							? 'a success with a raise'
							: 'a success'}.
			</strong>
			<span class="muted">{r.dice}{r.plus ? `, ${signed(r.plus)}` : ''}.</span>
			{#if r.tries > 1 && !r.crit}
				<span class="muted">The best of {r.tries} rolls.</span>
			{/if}
			{#if r.opposed && r.raises < 0 && r.total >= r.tn}
				<span class="muted">They did as well or better.</span>
			{/if}
			{#if !r.settle}<span class="muted">The GM takes it from here.</span>{/if}
		</p>
		{#if r.again}
			<button
				type="button"
				class={{ secondary: r.raises >= 0 }}
				disabled={busy}
				onclick={() => ask(m.id, { do: 'reroll' })}
			>
				Roll again with a Benny ({m.state.bennies} left)
			</button>
		{/if}
		{#if r.settle}
			<button
				type="button"
				class={{ secondary: r.again && r.raises < 0 }}
				disabled={busy}
				onclick={() => ask(m.id, { do: 'settle' })}
			>
				Let it stand
			</button>
		{/if}
	</div>
{/snippet}

{#snippet attacked(m: SeenMine, a: SeenAttack)}
	<div class="hit">
		<p>
			<strong>{m.name} attacked with {a.arm}{a.crit ? ': a Critical Failure' : ''}.</strong>
			<span class="muted">{a.dice}.</span>
			{#if a.tries > 1 && !a.crit}<span class="muted">The best of {a.tries} rolls.</span>{/if}
			{#if a.crit}<span class="muted">The GM takes it from here.</span>{/if}
			{#if a.wait}<span class="muted">The GM says who is caught in it.</span>{/if}
		</p>
		<ul class="shots">
			{#each a.shots as s, i (i)}
				<li>
					{s.to}: {s.how === 'clear'
						? ''
						: `${String(s.total).replace('-', '−')}${s.plus ? ` with ${signed(s.plus)}` : ''}, `}{SHOT[
						s.how
					]}{s.damage === undefined ? '' : `, ${s.damage} damage`}.
					{#if s.again}
						<button
							type="button"
							class="secondary"
							disabled={busy}
							onclick={() => ask(m.id, { do: 'redamage', hit: i })}
						>
							Roll its damage again with a Benny ({m.state.bennies} left)
						</button>
					{/if}
				</li>
			{/each}
		</ul>
		{#if a.roll}
			<button type="button" disabled={busy} onclick={() => ask(m.id, { do: 'damage' })}>
				Roll the damage
			</button>
		{:else if a.shots.some((s) => s.damage !== undefined && !s.done)}
			<span class="muted">The GM says what it does.</span>
		{/if}
		{#if a.again}
			<button
				type="button"
				class="secondary"
				disabled={busy}
				onclick={() => ask(m.id, { do: 'reroll' })}
			>
				Roll the attack again with a Benny ({m.state.bennies} left)
			</button>
		{/if}
	</div>
{/snippet}

<svelte:head><title>The fight · Character Forge</title></svelte:head>

{#if data.of}
	{@const who = data.watchers.find((w) => w.id === data.as)}
	<section class="card preview" aria-label="Preview for the GM">
		{#if who}
			<p>
				This is the page exactly as <strong>{who.name}</strong> sees it ({who.characters.join(
					', '
				)}). Nothing you press here is done.
			</p>
			{#if data.watchers.length > 1}
				<nav aria-label="Whose page to see">
					{#each data.watchers as w (w.id)}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a
							href="{resolve('/fight')}?of={data.of}&as={w.id}"
							aria-current={w.id === data.as ? 'page' : undefined}
						>
							{w.name}
						</a>
					{/each}
				</nav>
			{/if}
		{:else}
			<p>No player has a character in this fight. This is what one without any would see.</p>
		{/if}
		{#if !live.follows}
			<p class="warn">
				Their own page does not show this fight now: it is not open to players yet, or it shows
				another one.
			</p>
		{/if}
	</section>
{/if}
{#if trouble}
	<p class="error" role="alert">
		{#if trouble === 'signed out'}
			You are signed out, so this has stopped. <a href={resolve('/login')}>Sign in again</a>.
		{:else}
			The server did not answer, so this may be behind. Trying again.
		{/if}
	</p>
{/if}

{#if !view}
	<section class="card">
		<h1>The fight</h1>
		<p>There is no fight to follow now. When the GM shows one, it appears here by itself.</p>
	</section>
{:else}
	<div class={{ card: true, bar: true, mine: myTurn }} role="status">
		{#if !view.round}
			<strong>The fight is about to begin.</strong>
		{:else}
			<strong>Round {view.round}.</strong>
			{#if acting?.turn === 'ended'}
				{acting.hold ? 'You are on Hold.' : 'You have ended your turn.'}
			{:else if myTurn}
				<strong>Your turn: {names(now!)}.</strong>
			{:else if now}
				{names(now)}{now.card ? `, ${cardText(now.card)}` : ''}.
			{:else if view.over}
				Everyone has acted.
			{/if}
			{#if next}<span class="muted">Next: {names(next)}.</span>{/if}
		{/if}
		{#if acting?.turn === 'now'}
			<button type="button" disabled={busy} onclick={() => ask(acting.id, { do: 'end' })}>
				End your turn
			</button>
		{:else if acting?.turn === 'shared'}
			<span class="muted">Others act on this card too, so the GM ends the turn.</span>
		{/if}
		{#if acting && problem.id === BAR && problem.text}
			<span class="error">{problem.text}</span>
		{/if}
		{#if view.light}<span class="muted">Light: {lightName(view.light)}.</span>{/if}
	</div>

	{#each view.mine.filter((m) => m.hits.length || m.owed.length || m.roll || m.attack) as m (m.id)}
		<section
			id="roll-{m.id}"
			class="card hits"
			aria-label="For {m.name} to decide"
			aria-live="polite"
		>
			{#if m.roll}
				{@render rolled(m, m.roll)}
			{:else}
				{#each m.owed as o, i (i)}
					<div class="hit">
						<p><strong>{m.name} has a roll to make: {o.text}.</strong></p>
						{#if o.things && !o.things.length}
							<span class="muted">Nothing is in hand. Ask the GM.</span>
						{:else}
							{#if o.things && o.things.length > 1}
								<label>
									What was in it
									<select
										value={inHand(m.id, o)}
										onchange={(e) => (chosen[m.id] = e.currentTarget.value)}
									>
										{#each o.things as x (x.key)}<option value={x.key}>{x.name}</option>{/each}
									</select>
								</label>
							{/if}
							<button
								type="button"
								disabled={busy}
								onclick={() => ask(m.id, { do: 'roll', owed: i, thing: inHand(m.id, o) })}
							>
								Roll {o.trait}{o.plus ? ` ${signed(o.plus)}` : ''} against {o.tn}
							</button>
						{/if}
					</div>
				{/each}
			{/if}
			{#if m.attack}{@render attacked(m, m.attack)}{/if}
			{#each m.hits as h, i (i)}
				<div class="hit">
					<p>
						<strong>{m.name} is hit: {h.damage} damage, {wounds(h.wounds)}.</strong>
						{#if h.soaked}Soaked {h.soaked === h.wounds ? 'all of it' : h.soaked}.{/if}
						{#if !h.open}<span class="muted">The GM takes it from here.</span>{/if}
					</p>
					{#if h.open}
						<button type="button" disabled={busy} onclick={() => ask(m.id, { do: 'soak', hit: i })}>
							Soak{h.soaked ? ' again' : ''} with a Benny ({m.state.bennies} left)
						</button>
					{/if}
				</div>
			{/each}
			{#if problem.id === m.id && problem.text}<p class="error" role="alert">{problem.text}</p>{/if}
		</section>
	{/each}

	{#if view.map}
		<section class="card map">
			<h2>Map</h2>
			{#key `${view.map.w}|${view.map.h}`}
				<Board
					map={view.map}
					tiles={(size, x, y, key) =>
						`${resolve('/fight/tile/[size]/[x]/[y]', { size, x: String(x), y: String(y) })}?key=${key}${data.of ? `&of=${data.of}` : ''}`}
					{tokens}
					bind:selected={() => from, measure}
				/>
			{/key}
		</section>
	{/if}

	<div class={{ columns: view.mine.length + view.party.length > 0 }}>
		<section class="card">
			<h2>Turn order</h2>
			<ol>
				{#each view.turns as t (t.id)}
					<li
						class={{ now: t.now, done: t.done || t.who.every((c) => c.down) }}
						aria-current={t.now ? 'step' : undefined}
					>
						<span class={{ playing: true, red: /[HD]$|^R/.test(t.card ?? '') }}>
							{t.card ? cardText(t.card) : t.hold ? 'Hold' : '—'}
						</span>
						<ul>
							{#each t.who as c (c.id)}
								<li class={{ down: c.down }}>
									<span class="name {c.side}">{c.name}</span>
									{#if c.mine}<span class="tag open">you</span>{/if}
									{#each signs(c) as x (x)}<span class="tag bad">{x}</span>{/each}
									{#if numbers(c)}<span class="muted">{numbers(c)}</span>{/if}
								</li>
							{/each}
						</ul>
						{#if t.hold && t.card}<span class="tag gm">On Hold</span>{/if}
						{#if t.interrupted}<span class="tag">interrupted</span>{/if}
						{#if t.card && isJoker(t.card) && !t.done}<span class="tag open">+2</span>{/if}
					</li>
				{/each}
			</ol>
		</section>
		{#if account.length}
			<section class="card">
				<h2>What has happened</h2>
				<div class="account" aria-live="polite">
					{#each account as r, n (r.round)}
						<details open={n === 0}>
							<summary>{r.round ? `Round ${r.round}` : 'Before the first round'}</summary>
							<ul>
								{#each r.deeds as d, i (r.deeds.length - i)}
									<li class={{ me: d.atMine }}>
										{d.text}{d.to.length === 1 && (d.to[0]!.text || d.to[0]!.open) ? ':' : '.'}
										{#if d.to.length === 1}
											{@render outcome(d.to[0]!)}
										{:else}
											<ul>
												{#each d.to.filter((o) => o.text || o.open) as o, k (k)}
													<li>{o.name}: {@render outcome(o)}</li>
												{/each}
											</ul>
										{/if}
									</li>
								{/each}
							</ul>
						</details>
					{/each}
				</div>
			</section>
		{/if}
		<div class="own">
			{#each view.mine as m (m.id)}
				<Mine
					{m}
					round={view.round}
					targets={targets(m.id)}
					{busy}
					ask={(what) => ask(m.id, what)}
					problem={problem.id === m.id ? problem.text : ''}
				/>
			{/each}
			{#if view.party.length}
				<h2 class="party">{view.mine.length ? 'The rest of your party' : 'The party'}</h2>
				{#each view.party as m (m.id)}
					<Fellow {m} sheet={live.sheets.includes(m.characterId)} />
				{/each}
			{/if}
		</div>
	</div>
{/if}

<style>
	h1 {
		margin-top: 0;
	}
	h2 {
		margin: 0;
		font-size: 1.2rem;
	}
	.hits {
		/* Clear of the bar, which stays at the top. */
		scroll-margin-top: 7rem;
		border-color: var(--accent);
	}
	.hit {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 1rem;
		align-items: center;
	}
	.hit select {
		width: auto;
		max-width: 100%;
	}
	.hit label,
	.hit p,
	.hit button {
		margin: 0;
	}
	.shots {
		flex: 1 1 100%;
	}
	.shots li {
		padding: 0.15rem 0;
	}
	.hit + .hit {
		margin-top: 0.6rem;
	}
	summary {
		margin: 0.75rem 0 0.25rem;
		font-weight: 700;
		cursor: pointer;
	}
	.account li {
		padding: 0.35rem 0 0.35rem 0.6rem;
		border-left: 4px solid transparent;
	}
	.account .me {
		border-left-color: var(--accent);
		background: #fff;
	}
	.account li li {
		padding: 0.1rem 0;
	}
	/* The player's own beside the rest, or after it on a phone. */
	@media (min-width: 50rem) {
		.columns {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			grid-template-rows: auto 1fr;
			gap: 0 1rem;
			align-items: start;
		}
		.own {
			grid-column: 2;
			grid-row: 1 / span 2;
		}
	}
	.party {
		margin: 0 0 0.5rem;
	}
	.preview {
		border-style: dashed;
	}
	.preview p {
		margin: 0;
	}
	.preview .warn {
		margin-top: 0.5rem;
		color: var(--accent);
		font-weight: 600;
	}
	.preview nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 1rem;
		margin-top: 0.5rem;
	}
	.preview [aria-current] {
		font-weight: 700;
		text-decoration: none;
	}
	.map h2 {
		margin-bottom: 0.5rem;
	}
	section,
	.bar {
		margin-bottom: 1rem;
	}
	p {
		margin: 0.5rem 0 0;
	}
	.bar {
		position: sticky;
		top: 0;
		z-index: 1;
		padding: 0.75rem 1rem;
		font-size: 1.1rem;
		box-shadow: 0 2px 6px rgb(0 0 0 / 12%);
	}
	.bar button {
		margin: 0 0.5rem;
		min-height: 2.5rem;
	}
	.mine {
		border-color: var(--ok);
		box-shadow: inset 5px 0 0 var(--ok);
	}
	ol,
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	ol {
		margin-top: 0.5rem;
	}
	ol > li {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.75rem;
		align-items: baseline;
		padding: 0.5rem 0 0.5rem 0.6rem;
		border-top: 1px solid var(--rule);
		border-left: 4px solid transparent;
	}
	ol > .now {
		border-left-color: var(--accent);
		background: #fff;
	}
	ol > .done {
		opacity: 0.65;
	}
	ol ul {
		flex: 1 1 12rem;
	}
	ol ul li {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.5rem;
		align-items: baseline;
		padding: 0.1rem 0;
	}
	.name {
		font-weight: 600;
	}
	.name.heroes {
		color: var(--ok);
	}
	.name.foes {
		color: var(--accent);
	}
	.down .name {
		text-decoration: line-through;
	}
	.playing {
		min-width: 2.75rem;
		padding: 0.1rem 0.4rem;
		text-align: center;
		border: 1px solid var(--rule);
		border-radius: 4px;
		background: #fff;
		font-weight: 700;
	}
	.red {
		color: #a01c1c;
	}
</style>
