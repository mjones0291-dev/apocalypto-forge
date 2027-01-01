<script lang="ts">
	import {
		actsOf,
		cardText,
		countdown,
		currentUnit,
		FLAG_NAMES,
		FLAGS,
		FAULT_NAMES,
		fighterKey,
		hasTrait,
		isActive,
		isCold,
		isCounted,
		isJoker,
		LIGHTS,
		isOut,
		membersOf,
		readCard,
		roundOver,
		SIDE_NAMES,
		UNNAMED,
		unsettled,
		type Combatant,
		type Fight,
		type Unit
	} from '@sw-char/engine';
	import { tick, untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { FightRequest, FightView } from '#lib/server/fights.ts';
	import Act from '#lib/fight/Act.svelte';
	import MapPanel from '#lib/fight/MapPanel.svelte';
	import Matter from '#lib/fight/Matter.svelte';
	import Owed from '#lib/fight/Owed.svelte';
	import Watchers from '#lib/fight/Watchers.svelte';
	import Tracker, { type Change } from '#lib/Tracker.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** The fight as last heard from the server. */
	let view = $state.raw(untrack(() => data.view));
	$effect.pre(() => {
		view = data.view;
	});
	const f = $derived(view.fight);
	const now = $derived(currentUnit(f));
	const over = $derived(roundOver(f));
	const order = $derived(countdown(f));
	const holding = $derived(f.units.filter((u) => u.hold && isActive(f, u.id)));

	// ---- asking the server ------------------------------------------------------

	let problem = $state('');
	let waiting = $state(0);
	let queue = Promise.resolve();
	/**
	 * Do one thing after another, each worked out from the fight as the last one left it. If one
	 * is refused, those behind it are dropped: they were meant for another state of things.
	 */
	let run = 0;
	function ask(what: FightRequest | ((now: Fight) => FightRequest)) {
		const mine = run;
		waiting++;
		queue = queue.then(async () => {
			try {
				if (mine === run) await send(what);
			} catch (err) {
				run++;
				problem = err instanceof Error ? err.message : 'That did not work.';
			} finally {
				waiting--;
			}
		});
	}
	const ONCE = ['undo', 'actions', 'soak', 'reroll', 'forgo'];
	/** When only players have acted since, it is worked out again from how things are now. */
	async function send(what: FightRequest | ((now: Fight) => FightRequest), tries = 3) {
		problem = '';
		const one = typeof what === 'function' ? what(view.fight) : what;
		let res: Response;
		try {
			res = await fetch(resolve('/fights/[id]', { id: view.id }), {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ base: view.revision, last: view.log.at(-1)?.seq, ask: one })
			});
		} catch {
			throw new Error('The server did not answer. Check the connection and try again.');
		}
		const body = (await res.json().catch(() => null)) as
			FightView | { message?: string; now?: FightView } | null;
		if (res.ok && body && 'fight' in body) {
			view = body;
			return;
		}
		if (body && 'now' in body && body.now) {
			view = body.now;
			// Undoing is another matter: what is last is not what it was. Nor is a Benny spent on
			// what the player may just have rolled, or a roll of theirs waived.
			if (!ONCE.includes(one.type) && tries > 1) return send(what, tries - 1);
		} else if (res.status === 409) await invalidateAll();
		throw new Error((body && 'message' in body && body.message) || 'That did not work.');
	}

	/** Players act too, so ask now and then whether the fight has gone further. */
	let behind = $state(false);
	const watching = $derived(f.shared && !f.ended);
	$effect(() => {
		if (!watching) return;
		const id = view.id;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let asking = false;
		let over = false;
		async function look() {
			clearTimeout(timer);
			if (asking || over || document.visibilityState !== 'visible') return;
			asking = true;
			try {
				if (!waiting) {
					const res = await fetch(`${resolve('/fights/[id]', { id })}?seen=${view.revision}`, {
						redirect: 'manual',
						signal: AbortSignal.timeout(10_000)
					});
					if (res.status === 200) {
						const body = (await res.json()) as FightView;
						// What is being asked now is answered with the fight as it is then.
						if (!over && !waiting && body.revision > view.revision) view = body;
					} else if (res.status !== 204) throw new Error(String(res.status));
					behind = false;
				}
			} catch {
				behind = true;
			} finally {
				asking = false;
				if (!over) timer = setTimeout(look, 2000);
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
	/** What players have done this round, the newest first. */
	const theirs = $derived.by(() => {
		const from = view.log.findLastIndex((l) => l.type === 'deal');
		return view.log
			.slice(from + 1)
			.filter((l) => l.by !== undefined)
			.slice(-2)
			.reverse();
	});

	// ---- who is being looked at ---------------------------------------------------

	const turn = $derived(`${f.round}:${f.turns.join()}`);
	let picked = $state<{ turn: string; id: string }>();
	const up = (u: Unit) => membersOf(f, u.id).find((c) => !isOut(c.state, c.profile));
	/** Whoever was picked this turn, or else whoever's turn it is. */
	const shown = $derived<Combatant | undefined>(
		(picked?.turn === turn && f.combatants.find((c) => c.id === picked?.id)) ||
			(now && (up(now) ?? membersOf(f, now.id)[0])) ||
			f.combatants[0]
	);
	const unit = $derived(shown && f.units.find((u) => u.id === shown.unit));
	/** One combatant under its own name, which need not be written twice. */
	const alone = (u: Unit) => {
		const [only, ...rest] = membersOf(f, u.id);
		return !rest.length && only?.name === u.name;
	};
	let panel = $state<HTMLElement>();
	async function pick(id: string) {
		picked = { turn, id };
		// On a phone the panel is below the whole turn order.
		await tick();
		if (panel && panel.getBoundingClientRect().top > innerHeight / 2) panel.scrollIntoView();
	}

	const change: Change = (work, cost) => {
		const id = shown?.id;
		if (!id) return;
		ask((g) => {
			const c = g.combatants.find((x) => x.id === id);
			if (!c) throw new Error('That combatant is no longer in the fight.');
			return { type: 'change', id, patch: work(c.state), ...(cost ? { cost: cost(c.state) } : {}) };
		});
	};

	/** Rolls that what was done to them calls for. */
	const owing = $derived(
		f.combatants
			.filter((c) => !c.state.dead && f.fighters[fighterKey(c)])
			.flatMap((c) => c.owes.map((_, nth) => ({ c, nth })))
	);

	const signs = (c: Combatant) => {
		const s = c.state;
		return [
			...(s.dead
				? ['Dead']
				: s.incapacitated
					? [c.profile.wildCard ? 'Incapacitated' : 'Out']
					: []),
			...(s.wounds ? [`${s.wounds} ${s.wounds === 1 ? 'Wound' : 'Wounds'}`] : []),
			...(s.fatigue ? [['Fatigued', 'Exhausted', 'spent'][s.fatigue - 1]!] : []),
			...FLAGS.filter((x) => s[x] && x !== 'dead' && x !== 'incapacitated').map(
				(x) => FLAG_NAMES[x]
			),
			...Object.values(s.faults).map((x) => `weapon ${FAULT_NAMES[x]}`),
			...c.posture.map((x) => (x === 'aim' ? 'Aiming' : 'Defending')),
			...s.conditions.map((x) => (x.turns ? `${x.name} (${x.turns})` : x.name))
		];
	};

	// ---- cards ----------------------------------------------------------------------

	let byHand = $state(false);
	let typed = $state<Record<string, string>>({});
	const dealtTo = $derived(f.units.filter((u) => !u.hold && isActive(f, u.id)));
	const misread = $derived(
		byHand ? dealtTo.filter((u) => typed[u.id]?.trim() && !readCard(typed[u.id]!)) : []
	);
	function deal() {
		const cards = byHand
			? Object.fromEntries(
					dealtTo.flatMap((u) => {
						const c = readCard(typed[u.id] ?? '');
						return c ? [[u.id, c]] : [];
					})
				)
			: {};
		typed = {};
		ask({ type: 'deal', typed: cards });
	}
	let oneCard = $state('');
	function giveCard(e: SubmitEvent) {
		e.preventDefault();
		const card = readCard(oneCard);
		if (!unit) return;
		if (!card) {
			problem = `“${oneCard}” is not a card. Type it as 10H, QS or red joker.`;
			return;
		}
		oneCard = '';
		ask({ type: 'card', unit: unit.id, typed: card });
	}
	/** Who could pay for a better card for this turn: anyone in it, and the GM for a foe's. */
	const payers = $derived.by(() => {
		if (!unit?.card || unit.done || f.ended) return [];
		const own = membersOf(f, unit.id).filter((c) => c.state.bennies > 0);
		return [
			...own.map((c) => ({ id: c.id, name: c.name, has: c.state.bennies })),
			...(f.pool && membersOf(f, unit.id).some((c) => c.profile.kind !== 'pc')
				? [{ id: 'pool', name: 'the GM', has: f.pool }]
				: [])
		];
	});

	/** Whoever could make this turn's foes draw again with Forewarning (HC p. 61). */
	const seers = $derived.by(() => {
		if (!unit?.card || unit.done || f.ended || isJoker(unit.card)) return [];
		const sides = membersOf(f, unit.id).map((c) => c.side);
		return f.combatants.filter((c) => {
			const x = f.fighters[fighterKey(c)];
			return (
				x &&
				hasTrait(x, 'forewarning') &&
				c.state.bennies > 0 &&
				!isOut(c.state, c.profile) &&
				!sides.includes(c.side)
			);
		});
	});
	const ready = $derived(shown && Boolean(f.fighters[fighterKey(shown)]));

	/** The roll on the table is above the turn order: bring it into view when one is made. */
	let table = $state<HTMLElement>();
	async function act(what: FightRequest) {
		ask(what);
		await queue;
		await tick();
		if (f.matter && table && table.getBoundingClientRect().top < 0) table.scrollIntoView();
	}

	// ---- joining, notes ---------------------------------------------------------------

	const canJoin = $derived(
		data.characters.filter((c) => !f.combatants.some((x) => x.keep && x.characterId === c.id))
	);
	let joinId = $state('');
	let joinCount = $state(1);
	let joinSide = $state<'heroes' | 'foes' | 'others'>('foes');
	let joinKeep = $state(false);
	const joining = $derived(canJoin.find((c) => c.id === joinId));
	function join(e: SubmitEvent) {
		e.preventDefault();
		if (!joining) return;
		ask({
			type: 'join',
			who: [
				{
					characterId: joining.id,
					count: joining.pc ? 1 : joinCount,
					side: joinSide,
					keep: joinKeep && joinCount === 1
				}
			]
		});
		joinId = '';
		joinCount = 1;
		joinKeep = false;
	}
	let note = $state('');
	function addNote(e: SubmitEvent) {
		e.preventDefault();
		if (!note.trim()) return;
		ask({ type: 'note', text: note });
		note = '';
	}
	const unseen = $derived(f.combatants.filter((c) => !c.shown).length);
	const at = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { timeStyle: 'short' });
	const log = $derived([...view.log].reverse());
	const combatant = (id: string) => f.combatants.find((c) => c.id === id);
	/** The turns a Tactician's card can still go to. */
	const takers = $derived(order.filter((u) => u.card && !u.done && isActive(f, u.id)));
</script>

<svelte:head><title>{view.name} · Character Forge</title></svelte:head>

<div class="wide">
	<p class="back"><a href={resolve('/fights')}>All fights</a></p>
	<h1>{view.name}</h1>
	{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

	<div class="bar card">
		<div class="turn">
			{#if f.ended}
				<strong>This fight is over.</strong>
				{#each data.log as l (l.id)}
					<a href="{resolve('/calendar/[date]', { date: l.date })}#{l.id}">In the log: {l.title}</a>
				{:else}
					<a href="{resolve('/calendar/log/new')}?fight={view.id}">Write it in the log</a>
				{/each}
			{:else if !f.round}
				<strong>Ready.</strong> Deal the first round.
			{:else}
				<strong>Round {f.round}.</strong>
				{#if now}
					{now.name}{now.card ? `, ${cardText(now.card)}` : ''}
				{:else if holding.length}
					Everyone else has acted. On Hold: {holding.map((u) => u.name).join(', ')}.
				{:else}
					Everyone has acted.
				{/if}
			{/if}
		</div>
		<div class="buttons">
			{#if !f.ended}
				{#if over}
					<button type="button" onclick={deal} disabled={waiting > 0 || misread.length > 0}>
						Deal round {f.round + 1}
					</button>
					<label class="tick"><input type="checkbox" bind:checked={byHand} /> Type cards</label>
				{:else}
					<button
						type="button"
						onclick={() => ask({ type: 'next', ...(now ? { unit: now.id } : {}) })}
						disabled={waiting > 0}
					>
						Turn done
					</button>
				{/if}
			{/if}
			<button
				type="button"
				class="secondary"
				disabled={waiting > 0 || view.log.length < 2}
				title={view.log.at(-1)?.text}
				onclick={() => ask({ type: 'undo' })}
			>
				Undo{view.log.at(-1)?.by ? `, ${view.log.at(-1)!.by}` : ''}
			</button>
			{#if !f.ended}
				<label class="light">
					Light
					<select
						value={f.light}
						disabled={waiting > 0}
						onchange={(e) => ask({ type: 'light', light: Number(e.currentTarget.value) })}
					>
						{#each LIGHTS as l (l.value)}
							<option value={l.value}>{l.name}{l.value ? `, −${-l.value}` : ''}</option>
						{/each}
					</select>
				</label>
				<span class="pool">
					GM Bennies
					<button
						type="button"
						class="secondary"
						aria-label="One GM Benny less"
						disabled={!f.pool}
						onclick={() => ask((g) => ({ type: 'pool', n: Math.max(0, g.pool - 1) }))}
					>
						−
					</button>
					<output aria-label="GM Bennies">{f.pool}</output>
					<button
						type="button"
						class="secondary"
						aria-label="One GM Benny more"
						onclick={() => ask((g) => ({ type: 'pool', n: g.pool + 1 }))}
					>
						+
					</button>
				</span>
			{/if}
		</div>
		{#if f.shared && !f.ended}
			<a class="watched" href="#watchers">
				Players are following{unseen ? `; ${unseen} hidden from them` : ''}
			</a>
		{/if}
		{#if theirs.length && !f.ended}
			<ul class="theirs" aria-live="polite">
				{#each theirs as l (l.seq)}
					<li>
						<strong>{l.by}:</strong>
						{l.text}
						<button
							type="button"
							class="link"
							disabled={waiting > 0}
							aria-label="Undo this by {l.by}"
							onclick={() => ask({ type: 'undo', seq: l.seq })}
						>
							Undo this
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		{#if behind}
			<p class="error">The server did not answer, so what players do may not show. Trying again.</p>
		{/if}
		{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	</div>

	{#each f.ended ? [] : f.spare as s, i (i)}
		<div class="card spare">
			{combatant(s.from)?.name} has the {cardText(s.card)} to give to an allied Extra in Command Range:
			{#each takers.filter( (u) => membersOf(f, u.id).some((c) => c.side === combatant(s.from)?.side && !c.profile.wildCard) ) as u (u.id)}
				<button
					type="button"
					class="secondary"
					onclick={() => ask({ type: 'give', from: s.from, card: s.card, unit: u.id })}
				>
					{u.name}, for the {cardText(u.card!)}
				</button>
			{/each}
			<button
				type="button"
				class="link"
				onclick={() => ask({ type: 'give', from: s.from, card: s.card })}
			>
				Discard it
			</button>
		</div>
	{/each}

	{#if f.matter}
		<div class="table" bind:this={table}>
			{#key f.matter.title}
				<Matter {f} m={f.matter} ask={act} busy={waiting > 0} />
			{/key}
		</div>
	{/if}
	{#if !unsettled(f.matter)}
		{#each owing as { c, nth } (`${c.id}:${nth}:${c.owes.length}`)}
			<Owed {f} {c} {nth} ask={act} busy={waiting > 0} />
		{/each}
	{/if}

	{#if !f.ended}
		<MapPanel {f} maps={data.maps} {ask} busy={waiting > 0} {pick} />
	{/if}

	<div class="columns">
		<section class="card order">
			<h2>Turn order</h2>
			<ol>
				{#each order as u (u.id)}
					<li
						class={{
							now: u.id === now?.id,
							done: u.done || !isActive(f, u.id),
							paused: f.turns.includes(u.id) && u.id !== now?.id,
							alone: alone(u)
						}}
						aria-current={u.id === now?.id ? 'step' : undefined}
					>
						<div class="unit">
							<span class={{ playing: true, red: /[HD]$|^R/.test(u.card ?? '') }}>
								{u.card ? cardText(u.card) : u.hold ? 'Hold' : '—'}
							</span>
							{#if !alone(u)}<strong>{u.name}</strong>{/if}
							{#if u.hold && u.card}<span class="tag gm">On Hold</span>{/if}
							{#if u.card && isJoker(u.card) && !u.done}<span class="tag open">
									+2 to Trait and damage rolls
								</span>{/if}
							{#if f.turns.includes(u.id) && u.id !== now?.id}<span class="tag">
									interrupted
								</span>{/if}
							{#if over && byHand && dealtTo.includes(u)}
								<input
									class="cardbox"
									bind:value={typed[u.id]}
									placeholder="10H"
									aria-label="Card for {u.name}"
									aria-invalid={misread.includes(u)}
								/>
							{/if}
						</div>
						<ul>
							{#each membersOf(f, u.id) as c (c.id)}
								<li
									class={{ who: true, picked: c.id === shown?.id, out: isOut(c.state, c.profile) }}
								>
									<button type="button" class="name {c.side}" onclick={() => pick(c.id)}>
										{c.name}
									</button>
									<span class="signs">
										{#if f.shared && !f.ended && !c.shown}<span class="tag gm">hidden</span>{/if}
										{#each signs(c) as x (x)}<span class="tag bad">{x}</span>{/each}
									</span>
									{#if !c.profile.wildCard && !f.ended}
										<button
											type="button"
											class="link"
											aria-label="{c.name}: Shaken"
											onclick={() =>
												ask((g) => ({
													type: 'change',
													id: c.id,
													patch: {
														shaken: !g.combatants.find((x) => x.id === c.id)?.state.shaken
													}
												}))}
										>
											{c.state.shaken ? 'Recovers' : 'Shaken'}
										</button>
										<button
											type="button"
											class="link"
											aria-label="{c.name}: out of the fight"
											onclick={() =>
												ask((g) => ({
													type: 'change',
													id: c.id,
													patch: {
														incapacitated: !g.combatants.find((x) => x.id === c.id)?.state
															.incapacitated
													}
												}))}
										>
											{c.state.incapacitated ? 'Back in' : 'Out'}
										</button>
									{/if}
								</li>
							{/each}
						</ul>
					</li>
				{/each}
			</ol>
			{#if misread.length}
				<p class="error">
					Not a card: {misread.map((u) => typed[u.id]).join(', ')}. Type it as 10H, QS or red joker,
					or leave it empty to have it dealt.
				</p>
			{/if}
		</section>

		{#if shown && unit}
			<section class="card panel" bind:this={panel} aria-label="{shown.name}, details">
				<div class="head">
					<h2>
						<a href={resolve('/characters/[id]/sheet', { id: shown.characterId })} target="_blank">
							{shown.name}
						</a>
					</h2>
					<span class="muted">
						{SIDE_NAMES[shown.side]}{shown.profile.wildCard ? '' : ', Extra'}{shown.keep
							? ''
							: '; not kept after the fight'}
					</span>
				</div>
				<p class="stats">
					Pace <strong>{shown.profile.pace}</strong> · Parry
					<strong>{shown.profile.parry}</strong>
					· Toughness <strong>{shown.profile.toughness}</strong>
				</p>
				{#if (view.versions[shown.characterId] ?? 0) > shown.version && !f.ended}
					<p>
						The sheet has changed since.
						<button
							type="button"
							class="link"
							onclick={() => ask({ type: 'sheet', characterId: shown.characterId })}
						>
							Use the newer sheet
						</button>
					</p>
				{/if}

				{#if !f.ended && f.round}
					<div class="buttons">
						{#if unit.id !== now?.id && !unit.done && (unit.card || unit.hold) && isActive(f, unit.id)}
							<button
								type="button"
								class="secondary"
								onclick={() => ask({ type: 'go', unit: unit.id })}
							>
								{unit.hold ? 'Act from Hold' : 'Act now'}
							</button>
						{/if}
						{#if unit.card && !unit.done && !unit.hold && isActive(f, unit.id)}
							<button
								type="button"
								class="secondary"
								onclick={() => ask({ type: 'hold', unit: unit.id })}
							>
								Hold
							</button>
						{/if}
						{#each payers as p (p.id)}
							<button
								type="button"
								class="secondary"
								onclick={() => ask({ type: 'card', unit: unit.id, paidBy: p.id })}
							>
								New card for a Benny from {p.name} ({p.has})
							</button>
						{/each}
						{#each seers as c (c.id)}
							<button
								type="button"
								class="secondary"
								onclick={() => ask({ type: 'forewarn', by: c.id, unit: unit.id })}
							>
								Forewarning: {c.name} makes it draw again for a Benny ({c.state.bennies})
							</button>
						{/each}
						{#if !unit.card && !unit.hold && isActive(f, unit.id)}
							<button
								type="button"
								class="secondary"
								onclick={() => ask({ type: 'card', unit: unit.id })}
							>
								Deal in now
							</button>
						{/if}
					</div>
					{#if unit.hold && unit.id !== now?.id && now}
						<p class="muted">
							To interrupt, both roll Athletics; the lower acts after (SWADE p. 102).
						</p>
					{/if}
				{/if}

				{#if !f.ended && isCounted(f, shown)}
					{@const a = actsOf(shown)}
					<div class="acts">
						<span class={{ over: a.spent > a.of }}>
							Actions: <strong>{a.spent} of {a.of}</strong> used
						</span>
						<label>
							Takes
							<select
								value={a.of}
								disabled={waiting > 0}
								onchange={(e) =>
									ask({ type: 'actions', id: shown.id, of: Number(e.currentTarget.value) })}
							>
								{#each [1, 2, 3] as n (n)}<option value={n}>{n}</option>{/each}
								{#if a.of > 3}<option value={a.of}>{a.of}</option>{/if}
							</select>
						</label>
						<button
							type="button"
							class="link"
							disabled={waiting > 0}
							onclick={() => ask({ type: 'actions', id: shown.id, used: 1 })}
						>
							Use one
						</button>
						<button
							type="button"
							class="link"
							disabled={waiting > 0 || !a.spent}
							onclick={() => ask({ type: 'actions', id: shown.id, used: -1 })}
						>
							Hand one back
						</button>
					</div>
				{/if}

				{#if !f.ended}
					{#if ready}
						{#key `${shown.id}@${shown.version}`}
							<Act {f} c={shown} ask={act} busy={waiting > 0} />
						{/key}
					{:else}
						<p>
							To have attacks and rolls worked out here,
							<button
								type="button"
								class="link"
								onclick={() => ask({ type: 'sheet', characterId: shown.characterId })}
							>
								take {shown.profile.name}'s sheet again
							</button>.
						</p>
					{/if}
				{/if}

				{#if f.light && !f.ended}
					<label class="tick">
						<input
							type="checkbox"
							checked={!isCold(f, shown)}
							disabled={waiting > 0}
							onchange={() => ask({ type: 'cold', ids: [shown.id], cold: !isCold(f, shown) })}
						/>
						Warm: thermal sights and Infravision can find it
					</label>
				{/if}

				{#key shown.id}
					<Tracker profile={shown.profile} state={shown.state} {change} disabled={f.ended} />
				{/key}

				{#if !f.ended}
					<details>
						<summary>Name, side, turn, what players see, leaving</summary>
						<form
							class="line"
							onsubmit={(e) => {
								e.preventDefault();
								const name = String(new FormData(e.currentTarget).get('name') ?? '');
								ask({ type: 'rename', id: shown.id, name });
							}}
						>
							<label for="who">Name in this fight</label>
							<input id="who" name="name" maxlength="120" value={shown.name} required />
							<button class="secondary" type="submit">Rename</button>
						</form>
						{#if shown.shown}
							<form
								class="line"
								onsubmit={(e) => {
									e.preventDefault();
									const name = String(new FormData(e.currentTarget).get('known') ?? '');
									ask({ type: 'known', id: shown.id, name });
								}}
							>
								<label for="known">Players know it as</label>
								<input
									id="known"
									name="known"
									maxlength="120"
									value={shown.alias ?? shown.profile.name}
									required
								/>
								<button class="secondary" type="submit">Change</button>
								<button
									class="link"
									type="button"
									onclick={() => ask({ type: 'hide', ids: [shown.id] })}
								>
									Hide from players
								</button>
							</form>
						{:else}
							<form
								class="line"
								onsubmit={(e) => {
									e.preventDefault();
									const name = String(new FormData(e.currentTarget).get('known') ?? '');
									// Without a name it is only a foe to them.
									ask({
										type: 'show',
										who: [{ ids: [shown.id], ...(name.trim() ? { name } : {}) }]
									});
								}}
							>
								{#if shown.alias || shown.profile.kind === 'pc'}
									<span>Hidden from players.</span>
								{:else}
									<label for="known">Hidden. Show it as</label>
									<input
										id="known"
										name="known"
										maxlength="120"
										placeholder={UNNAMED[shown.side]}
									/>
								{/if}
								<button class="secondary" type="submit">Show to players</button>
							</form>
						{/if}
						<div class="line">
							<label for="side">Side</label>
							<select
								id="side"
								value={shown.side}
								onchange={(e) =>
									ask({ type: 'side', id: shown.id, side: e.currentTarget.value as 'foes' })}
							>
								{#each Object.entries(SIDE_NAMES) as [k, n] (k)}<option value={k}>
										{n}
									</option>{/each}
							</select>
						</div>
						<div class="line">
							<label for="with">Acts with</label>
							<select
								id="with"
								value={unit.id}
								onchange={(e) => {
									const to = e.currentTarget.value;
									ask({ type: 'unit', ids: [shown.id], ...(to ? { with: to } : {}) });
								}}
							>
								{#each f.units as u (u.id)}<option value={u.id}>{u.name}</option>{/each}
								{#if membersOf(f, unit.id).length > 1}<option value="">its own card</option>{/if}
							</select>
						</div>
						{#if f.round}
							<form class="line" onsubmit={giveCard}>
								<label for="card">Card for {unit.name}</label>
								<input id="card" class="cardbox" bind:value={oneCard} placeholder="10H" required />
								<button class="secondary" type="submit">Give it</button>
							</form>
						{/if}
						<button
							type="button"
							class="secondary leave"
							onclick={() => ask({ type: 'leave', ids: [shown.id] })}
						>
							{shown.name} leaves the fight
						</button>
					</details>
				{/if}
			</section>
		{/if}
	</div>

	{#if !f.ended}
		<Watchers {f} fightId={view.id} {ask} busy={waiting > 0} />
		<section class="card">
			<h2>Add to the fight</h2>
			<form class="line" onsubmit={join}>
				<select
					bind:value={joinId}
					onchange={() => (joinSide = joining?.pc ? 'heroes' : 'foes')}
					required
					aria-label="Who joins"
				>
					<option value="" disabled>Who?</option>
					{#each canJoin as c (c.id)}
						<option value={c.id}>{c.name}{c.pc || c.wildCard ? '' : ' (Extra)'}</option>
					{/each}
				</select>
				{#if joining && !joining.pc}
					<input
						type="number"
						class="num"
						min="1"
						max="60"
						bind:value={joinCount}
						required
						aria-label="How many"
					/>
				{/if}
				<select bind:value={joinSide} aria-label="Side">
					{#each Object.entries(SIDE_NAMES) as [k, n] (k)}<option value={k}>{n}</option>{/each}
				</select>
				{#if joining && !joining.pc && joinCount === 1}
					<label class="tick">
						<input type="checkbox" bind:checked={joinKeep} /> Keep what happens
					</label>
				{/if}
				<button class="secondary" type="submit" disabled={!joining}>Add</button>
			</form>
		</section>
	{/if}

	<section class="card">
		<h2>What has happened</h2>
		<form class="line" onsubmit={addNote}>
			<input
				class="grow"
				bind:value={note}
				maxlength="1000"
				placeholder="The barn catches fire."
				aria-label="Note"
			/>
			<button class="secondary" type="submit" disabled={!note.trim()}>Add a note</button>
		</form>
		<ol class="log">
			{#each log as l (l.seq)}
				<li class={{ round: l.type === 'deal', note: l.type === 'note' }}>
					<span class="muted">{at(l.at)}{l.by ? ` ${l.by}` : ''}</span>
					{l.text}
				</li>
			{/each}
		</ol>
	</section>

	<details>
		<summary>{f.ended ? 'Rename, delete' : 'Rename, end the fight'}</summary>
		<form method="POST" action="?/rename" class="line">
			<label for="name">Name</label>
			<input id="name" name="name" maxlength="120" required value={view.name} />
			<button class="secondary" type="submit">Rename</button>
		</form>
		{#if f.ended}
			<form
				method="POST"
				action="?/remove"
				onsubmit={(e) => {
					if (!confirm(`Delete the record of ${view.name}? This cannot be undone.`))
						e.preventDefault();
				}}
			>
				<button class="secondary" type="submit">Delete the record</button>
			</form>
		{:else}
			<p class="muted">
				Wounds, Fatigue, Bennies, Power Points, rounds and Wear stay with every player character,
				and with others marked to keep. Shaken and the like are over.
			</p>
			<button type="button" onclick={() => ask({ type: 'end' })}>End the fight</button>
		{/if}
	</details>
</div>

<style>
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.9rem;
		align-items: center;
		margin: 0.6rem 0;
	}
	.acts label {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		margin: 0;
	}
	.acts select {
		width: auto;
	}
	.acts .over {
		color: var(--accent);
	}
	h1 {
		margin: 0 0 0.75rem;
	}
	h2 {
		margin: 0 0 0.5rem;
		font-size: 1.2rem;
	}
	.back {
		margin: 0 0 0.25rem;
	}
	.light {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		margin: 0;
		font-weight: 400;
	}
	.light select {
		width: auto;
	}
	.theirs {
		list-style: none;
		margin: 0.4rem 0 0;
		padding: 0;
		font-size: 0.95rem;
	}
	section,
	.spare,
	.bar {
		margin-bottom: 1rem;
	}
	.wide :global(button) {
		margin: 0;
	}
	.bar {
		position: sticky;
		top: 0;
		z-index: 2;
		padding: 0.75rem 1rem;
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
		align-items: center;
		box-shadow: 0 2px 6px rgb(0 0 0 / 12%);
	}
	.bar .error {
		flex-basis: 100%;
		margin: 0;
	}
	.watched {
		flex-basis: 100%;
		font-size: 0.9rem;
	}
	.turn {
		flex: 1 1 16rem;
		font-size: 1.1rem;
	}
	.buttons,
	.line,
	.spare {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}
	.table {
		scroll-margin-top: 10.5rem;
	}
	.panel {
		scroll-margin-top: 10.5rem;
	}
	.panel > .buttons {
		margin-bottom: 0.75rem;
	}
	.pool {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
	}
	.pool button {
		padding: 0.25rem 0.6rem;
	}
	.tick {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
		margin: 0;
		font-weight: normal;
	}
	.columns {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
		gap: 0 1rem;
		align-items: start;
	}
	ol,
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.order > ol > li {
		border-top: 1px solid var(--rule);
		border-left: 4px solid transparent;
		padding: 0.5rem 0 0.5rem 0.6rem;
	}
	.order > ol > .now {
		border-left-color: var(--accent);
		background: #fff;
	}
	.order > ol > .paused {
		border-left-color: var(--warn);
	}
	.order > ol > .done {
		opacity: 0.65;
	}
	.unit {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.6rem;
		align-items: center;
	}
	.alone {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.5rem;
		align-items: center;
	}
	.alone > ul {
		flex: 1 1 10rem;
	}
	.alone .name {
		font-weight: 700;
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
	.cardbox {
		width: 7rem;
	}
	.cardbox[aria-invalid='true'] {
		border-color: var(--accent);
	}
	.who {
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem 0.75rem;
		align-items: center;
		padding: 0.15rem 0.35rem;
		border-radius: 4px;
	}
	.who .name {
		background: none;
		padding: 0.2rem 0;
		color: var(--ink);
		font-weight: 400;
		text-align: left;
	}
	.who .name.heroes {
		color: var(--ok);
	}
	.who .name.foes {
		color: var(--accent);
	}
	.picked {
		outline: 1px solid var(--rule);
		background: var(--paper);
	}
	.picked .name {
		font-weight: 700;
	}
	.out .name {
		text-decoration: line-through;
	}
	.signs {
		flex: 1;
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 1rem;
		align-items: baseline;
	}
	.stats {
		margin: 0 0 0.75rem;
	}
	.line {
		margin-top: 0.5rem;
	}
	.line label {
		margin: 0;
	}
	.line input:not([type='checkbox'], .num, .cardbox) {
		flex: 1 1 10rem;
		width: auto;
	}
	.line select {
		width: auto;
		max-width: 100%;
	}
	.num {
		width: 5rem;
	}
	.leave {
		margin-top: 0.75rem !important;
	}
	.panel details {
		margin-top: 1rem;
	}
	summary {
		cursor: pointer;
	}
	.log {
		margin-top: 0.75rem;
		max-height: 24rem;
		overflow-y: auto;
	}
	.log li {
		padding: 0.25rem 0;
		border-top: 1px solid var(--rule);
	}
	.log .round {
		font-weight: 600;
	}
	.log .note {
		font-style: italic;
	}
	@media (max-width: 760px) {
		.columns {
			grid-template-columns: minmax(0, 1fr);
		}
		.bar {
			padding: 0.5rem 0.75rem;
		}
	}
</style>
