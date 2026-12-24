<script lang="ts">
	import {
		membersOf,
		REVEALS,
		UNNAMED,
		type Combatant,
		type Fight,
		type Reveal
	} from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import type { FightRequest } from '#lib/server/fights.ts';

	/** Whether players can follow the fight, and what they see of everyone but themselves. */
	let {
		f,
		fightId,
		ask,
		busy
	}: { f: Fight; fightId: string; ask: (what: FightRequest) => void; busy: boolean } = $props();

	interface Lot {
		key: string;
		/** What the GM calls them. */
		title: string;
		who: Combatant[];
	}
	/** Those of one sheet on one card go together: a squad is shown in one step. */
	const lots = (of: Combatant[]): Lot[] => {
		const out: Lot[] = [];
		for (const u of f.units)
			for (const c of membersOf(f, u.id).filter((x) => of.includes(x))) {
				const key = `${u.id}|${c.characterId}`;
				const lot = out.find((x) => x.key === key);
				if (lot) lot.who.push(c);
				else out.push({ key, title: c.name, who: [c] });
			}
		return out.map((l) =>
			l.who.length > 1 ? { ...l, title: `${l.who.length} × ${l.who[0]!.profile.name}` } : l
		);
	};
	const hidden = $derived(lots(f.combatants.filter((c) => !c.shown)));
	const shown = $derived(lots(f.combatants.filter((c) => c.shown && c.profile.kind !== 'pc')));

	/** Names typed for those still hidden. The sheet's own name is never offered: it may tell too much. */
	let typed = $state<Record<string, string>>({});
	/** Whoever needs no name: a player character has one, and so has anyone players have met. */
	const named = (l: Lot) => l.who.every((c) => c.profile.kind === 'pc' || c.alias);
	const unnamed = (l: Lot) => UNNAMED[l.who[0]!.side];
	const show = (some: Lot[]) =>
		ask({
			type: 'show',
			who: some.map((l) => ({
				ids: l.who.map((c) => c.id),
				name: typed[l.key]?.trim() || undefined
			}))
		});

	const LABELS: Record<Reveal, string> = {
		wounds: 'Wounds',
		parry: 'Parry',
		toughness: 'Toughness'
	};
	const sees = (l: Lot, what: Reveal) => l.who.every((c) => c.reveal.includes(what));
	const reveal = (l: Lot, what: Reveal) =>
		ask({
			type: 'reveal',
			ids: l.who.map((c) => c.id),
			what: REVEALS.filter((r) => (r === what ? !sees(l, r) : sees(l, r)))
		});
</script>

<section class="card" id="watchers">
	<h2>What players see</h2>
	<div class="line">
		<button
			type="button"
			class={{ secondary: f.shared }}
			disabled={busy}
			onclick={() => ask({ type: 'share', on: !f.shared })}
		>
			{f.shared ? 'Stop showing the fight' : 'Let players follow the fight'}
		</button>
		<a href="{resolve('/fight')}?of={fightId}" target="_blank">See what they see</a>
	</div>
	<p class="muted">
		{f.shared
			? 'Players follow it on their Fight page, and can attack, reload and spend Bennies there.'
			: 'Players see nothing of this fight yet.'}
		Player characters are on it from the start, and anyone else once you show them.
	</p>

	{#if hidden.length}
		<h3>Hidden from players</h3>
		<ul>
			{#each hidden as l (l.key)}
				<li>
					<form
						class="line"
						onsubmit={(e) => {
							e.preventDefault();
							show([l]);
						}}
					>
						<span class="title">{l.title}</span>
						{#if named(l)}
							<span class="grow muted">
								known as {l.who.map((c) => c.alias ?? c.name).join(', ')}
							</span>
						{:else}
							<label class="grow">
								shown as
								<input
									maxlength="120"
									value={typed[l.key] ?? ''}
									placeholder={unnamed(l)}
									oninput={(e) => (typed[l.key] = e.currentTarget.value)}
									aria-label="Name players see for {l.title}"
								/>
							</label>
						{/if}
						<button class="secondary" type="submit" disabled={busy} aria-label="Show {l.title}">
							Show
						</button>
					</form>
				</li>
			{/each}
		</ul>
		{#if hidden.length > 1}
			<button type="button" class="secondary" disabled={busy} onclick={() => show(hidden)}>
				Show all of these
			</button>
		{/if}
	{/if}

	{#if shown.length}
		<h3>Players see</h3>
		<ul>
			{#each shown as l (l.key)}
				<li class="line">
					<span class="title">{l.title}</span>
					<span class="grow">
						{#if l.who.some((c) => c.alias !== c.name)}
							<span class="muted">as</span>
							{l.who.map((c) => c.alias).join(', ')}
						{/if}
					</span>
					{#each REVEALS as r (r)}
						<label class="tick">
							<input
								type="checkbox"
								checked={sees(l, r)}
								disabled={busy}
								onchange={() => reveal(l, r)}
								aria-label="{LABELS[r]} of {l.title}"
							/>
							{LABELS[r]}
						</label>
					{/each}
					<button
						type="button"
						class="link"
						disabled={busy}
						aria-label="Hide {l.title}"
						onclick={() => ask({ type: 'hide', ids: l.who.map((c) => c.id) })}
					>
						Hide
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	section {
		margin-bottom: 1rem;
		scroll-margin-top: 10.5rem;
	}
	h2 {
		margin: 0 0 0.5rem;
		font-size: 1.2rem;
	}
	h3 {
		margin: 1rem 0 0.25rem;
		font-size: 1rem;
	}
	p {
		margin: 0.5rem 0 0;
	}
	button {
		margin: 0;
	}
	ul {
		list-style: none;
		margin: 0 0 0.5rem;
		padding: 0;
	}
	li {
		border-top: 1px solid var(--rule);
		padding: 0.4rem 0;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.75rem;
		align-items: center;
	}
	.title {
		flex: 0 1 14rem;
		font-weight: 600;
	}
	.grow {
		flex: 1 1 12rem;
	}
	label {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		margin: 0;
		font-weight: 400;
		white-space: nowrap;
	}
</style>
