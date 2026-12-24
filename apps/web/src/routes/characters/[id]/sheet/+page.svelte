<script lang="ts">
	import { signedNumber as signed, standing } from '@sw-char/engine';
	import { resolve } from '$app/paths';
	import Rich from '#lib/Rich.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const s = $derived(data.sheet);
	const pc = $derived(s.kind === 'pc');
	/** How the character stands, on the screen only: a printed sheet has its boxes empty. */
	const now = $derived(data.condition?.state);
	const lines = $derived(
		data.condition ? standing(data.condition.state, data.condition.profile) : []
	);

	/** What each Edge, Hindrance and power does, in a line. It is most of the second page. */
	let explain = $state(true);

	/** "M2022 battle rifle with GL (Wear 1)": the figure goes in the box. */
	const wearOf = (text: string) => /\(Wear (\d+)\)/.exec(text)?.[1] ?? '';
	const plain = (text: string) => text.replace(/\s*\(Wear \d+\)/, '');
	/** The first line a gear entry arms the character with carries that entry's Wear box. */
	const first = (i: number) => s.weapons.findIndex((w) => w.from === s.weapons[i]?.from) === i;
	const natural = (from: string) => !s.gear.some((g) => g.text === from);

	const ranks = $derived.by(() => {
		const out: { rank: string; rows: { n: number; text: string }[] }[] = [];
		for (const { rank, ...row } of data.ledger ?? []) {
			if (out.at(-1)?.rank !== rank) out.push({ rank, rows: [] });
			out.at(-1)!.rows.push(row);
		}
		return out;
	});
</script>

<svelte:head><title>{s.name} · Character sheet</title></svelte:head>

{#snippet boxes(n: number, label: string, marked = 0)}
	<span class="boxes" role="img" aria-label="{n} {label}{marked ? `, ${marked} marked` : ''}">
		{#each { length: n }, i (i)}<span class={{ box: true, marked: i < marked }}></span>{/each}
	</span>
{/snippet}

{#snippet items(list: typeof s.edges)}
	<ul class={{ items: true, short: !explain }}>
		{#each list as e, i (i)}
			<li>
				<strong>{e.name}</strong>{#if e.detail}&nbsp;({e.detail}){/if}{#if explain && e.summary}.
					<span class="what">{e.summary}</span>{/if}
			</li>
		{/each}
	</ul>
{/snippet}

<div class="tools">
	<a href={resolve('/characters/[id]', { id: data.id })}>Back to {s.name}</a>
	<label><input type="checkbox" bind:checked={explain} /> Say what Edges and powers do</label>
	<button type="button" onclick={() => window.print()}>Print</button>
</div>

<article class="sheet">
	<header>
		<h1>{s.name}</h1>
		<p>
			<Rich text={s.rank} />
			{#if data.background}{data.background}.{/if}
			{#if data.player}Player: {data.player}.{/if}
		</p>
	</header>

	<section class="band">
		{#each s.attributes as a (a.id)}
			<div class="stat">
				<span class="label">{a.name}</span><span class="value">{a.dice}</span>
			</div>
		{/each}
		<div class="stat strong">
			<span class="label">Parry</span><span class="value">{s.parry}</span>
		</div>
		<div class="stat strong">
			<span class="label">Toughness</span><span class="value">{s.toughness}</span>
		</div>
		<div class="stat strong wide">
			<span class="label">Pace</span><span class="value">{s.pace}</span>
		</div>
	</section>

	<p class="burden">
		<strong>Load {s.burden.carried} lb of {s.burden.limit}</strong>{s.burden.unknown
			? `, and ${s.burden.unknown} ${s.burden.unknown === 1 ? 'thing' : 'things'} of unknown weight`
			: ''}.
		{s.burden.text.join(' ')}
	</p>

	<section class="trackers">
		<div>
			<h2>Wounds</h2>
			{#if s.wounds}
				{@render boxes(s.wounds, 'Wounds', now?.wounds)}
				<span class="fine">−1 each, to −3 at most; then Incapacitated</span>
			{:else}<span class="fine">Out of the fight at the first Wound</span>{/if}
		</div>
		<div>
			<h2>Fatigue</h2>
			{@render boxes(2, 'levels of Fatigue', now?.fatigue)}
			<span class="fine">−1, −2; then Incapacitated</span>
		</div>
		{#if s.bennies}
			<div>
				<h2>Bennies</h2>
				{@render boxes(s.bennies, 'Bennies')}
				<span class="fine">+ ______</span>
				{#if now}<span class="fine now">{now.bennies} now</span>{/if}
			</div>
			<div>
				<h2>Conviction</h2>
				{@render boxes(1, 'Conviction token', now?.conviction)}
			</div>
		{/if}
		{#if s.arcane}
			<div>
				<h2>Power Points</h2>
				<span class="value">______ / {s.arcane.powerPoints}</span>
				{#if now}<span class="fine now">{now.powerPoints} now</span>{/if}
			</div>
		{/if}
	</section>

	{#if lines.length}
		<section class="now">
			<h2>As things stand</h2>
			<p>{lines.join(' · ')}</p>
		</section>
	{/if}

	<div class="columns">
		<section class="skills">
			<h2>Skills</h2>
			<ul>
				{#each s.skills as k, i (i)}
					<li>
						<span class="row"><strong>{k.name}</strong><span class="dice">{k.dice}</span></span>
						{#if k.specializations.length}
							<span class="fine">{k.specializations.join('; ')}</span>
						{/if}
					</li>
				{/each}
			</ul>
		</section>

		{#if s.shooting || s.fighting}
			<section class="grid">
				{#if s.shooting}
					<h2>Shooting by weapon</h2>
					<table>
						<thead>
							<tr>
								<th></th>
								{#each s.shooting.columns as col (col)}<th scope="col">{col}</th>{/each}
							</tr>
						</thead>
						<tbody>
							{#each s.shooting.rows as r (r.name)}
								<tr>
									<th scope="row">{r.name}</th>
									{#each r.cells as v, i (i)}<td class={{ own: v === 0 }}>{signed(v)}</td>{/each}
								</tr>
							{/each}
						</tbody>
					</table>
					<p>
						{#each s.shooting.off as o, i (o.name)}{i ? '; ' : ''}{o.name}
							<strong>{signed(o.value)}</strong>{/each}
					</p>
				{/if}
				{#if s.fighting}
					<h2>Fighting by weapon</h2>
					<p>
						{#each s.fighting as o, i (o.name)}{i ? '; ' : ''}{o.name}
							<strong>{signed(o.value)}</strong>{/each}
					</p>
				{/if}
				<p class="fine">Any other specialized skill is −2 off its specialization.</p>
			</section>
		{/if}
	</div>

	<section>
		<h2>Weapons</h2>
		<table class="weapons">
			<thead>
				<tr>
					<th>Weapon</th><th>Attack</th><th>Damage</th><th>AP</th><th>Range</th><th>RoF</th>
					<th>Shots</th><th>Wear</th>
				</tr>
			</thead>
			<tbody>
				{#each s.weapons as w, i (i)}
					<tr>
						<td>
							<strong>{w.name}</strong>
							<span class="fine">
								{[w.velocity, w.heavyWeapon ? 'Heavy Weapon' : '', w.notes]
									.filter(Boolean)
									.join('; ')}
							</span>
						</td>
						<td>
							<strong>{w.roll}</strong>
							{#if w.why}<span class="fine">{w.why}</span>{/if}
							{#if w.mount}
								<span class="fine">Hand-held: also Recoil −2, and Snapfire −2 if you moved.</span>
								<span class="fine">Bipod or tripod: {w.mount}, no Recoil.</span>
							{:else if w.mountOnly}
								<span class="fine">Fired only from a mount: no Recoil.</span>
							{/if}
						</td>
						<td>
							{w.dice}{#if w.weak}<span class="fine">no Reach or Parry bonus: Min Str</span>{/if}
						</td>
						<td>{w.ap ?? '—'}</td>
						<td>{w.range ?? '—'}</td>
						<td>{w.rof ?? '—'}</td>
						<td>
							{w.shots ?? '—'}
							{#if w.now}
								<span class="fine now">
									{w.now.loaded} loaded{w.now.mags.length
										? `; magazines ${w.now.mags.join(', ')}`
										: ''}
								</span>
							{/if}
						</td>
						<td>
							{#if first(i) && !natural(w.from)}<span class="wear">{wearOf(w.from)}</span>{/if}
						</td>
					</tr>
				{/each}
				{#if pc}
					{#each { length: 2 }, i (i)}
						<tr class="blank">
							<td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>
						</tr>
					{/each}
				{/if}
			</tbody>
		</table>
	</section>

	{#if s.arcane}
		<section>
			<h2>{s.arcane.background}: {s.arcane.skill} {s.arcane.dice}</h2>
			<div class="magic">
				<table>
					<caption>
						Iron and electron{s.arcane.implants
							? `, implants ${signed(s.arcane.implants)} included`
							: ''}
					</caption>
					<tbody>
						{#each s.arcane.places as p (p.place)}
							<tr>
								<td>{p.place}</td><td>{signed(p.modifier)}</td><td><strong>{p.dice}</strong></td>
							</tr>
						{/each}
						<tr>
							<td>Within 100 yards of an active military system</td>
							<td colspan="2">a further {signed(s.arcane.military)}</td>
						</tr>
					</tbody>
				</table>
				<table class="powers">
					<thead><tr><th>Power</th><th>PP</th><th>Range</th><th>Duration</th></tr></thead>
					<tbody>
						{#each s.arcane.powers as p (p.id)}
							<tr>
								<td>
									<strong class="power">{p.name}</strong>{#if p.detail}&nbsp;({p.detail}){/if}
									{#if explain && p.summary}<span class="fine">{p.summary}</span>{/if}
								</td>
								<td>{p.pp}</td><td>{p.range}</td><td>{p.duration}</td>
							</tr>
						{/each}
						{#each { length: s.arcane.open }, i (i)}
							<tr class="blank"><td></td><td></td><td></td><td></td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}

	{#if s.abilities.length}
		<section>
			<h2>Special Abilities</h2>
			<ul class="items">
				{#each s.abilities as a, i (i)}<li><Rich text={a} /></li>{/each}
			</ul>
		</section>
	{/if}
	{#if s.hindrances.length}
		<section>
			<h2>Hindrances</h2>
			{@render items(s.hindrances)}
		</section>
	{/if}
	{#if s.edges.length}
		<section>
			<h2>Edges</h2>
			{@render items(s.edges)}
		</section>
	{/if}
	{#if s.augmentations}
		<section>
			<h2>Augmentations</h2>
			<p>{s.augmentations}</p>
		</section>
	{/if}

	<div class="columns even">
		{#if s.armor.length}
			<section>
				<h2>Armor</h2>
				<table>
					<tbody>
						{#each s.armor as a, i (i)}
							<tr>
								<td><strong>{a.name}</strong></td>
								<td>{a.parry ? `Parry +${a.parry}` : `+${a.armor}`}</td>
								<td>
									{a.covers.join(', ')}{a.layer && s.armor.length > 1
										? ` (${a.layer} layer)`
										: ''}{a.minStr ? `; Min Str ${a.minStr}` : ''}
								</td>
								<td><span class="wear"></span></td>
							</tr>
						{/each}
					</tbody>
				</table>
			</section>
		{/if}
		{#if pc || s.gear.length}
			<section>
				<h2>Gear</h2>
				<ul class="gear">
					{#each s.gear as g, i (i)}<li>
							{#if g.now === g.text}{plain(g.text)}{:else}<span class="now">
									{plain(g.now)}
								</span><span class="written">{plain(g.text)}</span>{/if}
						</li>{/each}
				</ul>
				{#if pc}<p class="write"></p>
					<p class="write"></p>{/if}
			</section>
		{/if}
	</div>
	{#if s.armor.length || s.gear.length}
		<p class="fine">
			Wear runs from 0 to 10: using an item is −1 at 6 and −2 at 8, and at 10 it does not work.
		</p>
	{/if}

	{#if ranks.length}
		<section>
			<h2>Advances</h2>
			<div class="ledger">
				{#each ranks as r (r.rank)}
					<div>
						<h3>{r.rank}</h3>
						<ol>
							{#each r.rows as a (a.n)}<li value={a.n} class={{ open: !a.text }}>
									{a.text}
								</li>{/each}
						</ol>
					</div>
				{/each}
			</div>
		</section>
	{/if}

	{#if data.concept || data.ties || data.notes}
		<section>
			<h2>Who they are</h2>
			{#if data.concept}<p class="pre">{data.concept}</p>{/if}
			{#if data.ties}<p class="pre"><strong>Ties:</strong> {data.ties}</p>{/if}
			{#if data.notes}<p class="pre"><strong>Notes:</strong> {data.notes}</p>{/if}
		</section>
	{/if}
</article>

<style>
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.25rem;
		align-items: center;
		margin-bottom: 1rem;
	}
	.tools label {
		margin: 0;
		font-weight: 400;
		flex: 1;
	}
	.tools button {
		margin: 0;
	}
	.sheet {
		background: #fff;
		color: #111;
		border: 1px solid var(--rule);
		padding: 1.5rem;
		font-size: 0.85rem;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	header {
		border-bottom: 2px solid #111;
		margin-bottom: 0.6rem;
	}
	h1 {
		margin: 0;
		font-size: 1.6rem;
	}
	h2 {
		margin: 0 0 0.25rem;
		font-size: 0.95rem;
		border-bottom: 1px solid #999;
	}
	h3 {
		margin: 0;
		font-size: 0.85rem;
	}
	p {
		margin: 0 0 0.3rem;
	}
	section {
		margin-bottom: 0.7rem;
	}
	ul,
	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.fine {
		display: block;
		font-size: 0.75rem;
		color: #444;
	}
	.band,
	.trackers {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
	.stat {
		flex: 1 1 4.2rem;
		border: 1px solid #999;
		border-radius: 4px;
		padding: 0.2rem 0.4rem;
		text-align: center;
	}
	.stat.strong {
		border-color: #111;
	}
	.stat.wide {
		flex: 1.4 1 5.5rem;
	}
	.label {
		display: block;
		font-size: 0.7rem;
	}
	.value {
		font-weight: 700;
	}
	.trackers > div {
		flex: 1 1 8rem;
	}
	.trackers h2 {
		border: 0;
		margin: 0;
	}
	.boxes {
		display: inline-flex;
		gap: 0.25rem;
	}
	.box {
		display: inline-block;
		width: 1.05rem;
		height: 1.05rem;
		border: 1.5px solid #111;
		border-radius: 3px;
	}
	.marked {
		background: #8a2f1d;
	}
	.columns {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
	}
	.columns > section {
		flex: 1 1 16rem;
	}
	.columns > .skills {
		flex-grow: 2;
	}
	.skills ul {
		columns: 2 11rem;
		column-gap: 1.25rem;
	}
	.skills li {
		break-inside: avoid;
		padding: 0.1rem 0;
		border-bottom: 1px dotted #999;
	}
	.row {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
	}
	.dice {
		font-weight: 700;
		white-space: nowrap;
	}
	th,
	td {
		padding: 0.15rem 0.35rem;
		border-bottom: 1px solid #ccc;
	}
	tr {
		break-inside: avoid;
	}
	.grid th {
		font-size: 0.72rem;
		overflow-wrap: normal;
	}
	.grid td {
		text-align: center;
	}
	.own {
		font-weight: 700;
		background: #e8e4d8;
	}
	.weapons td:not(:first-child),
	.weapons th:not(:first-child),
	.powers td:not(:first-child) {
		overflow-wrap: normal;
	}
	.blank td {
		height: 1.5rem;
	}
	.wear {
		display: inline-block;
		min-width: 1.7rem;
		height: 1.15rem;
		border: 1px solid #111;
		text-align: center;
	}
	.power::first-letter {
		text-transform: uppercase;
	}
	.power {
		display: inline-block;
	}
	caption {
		text-align: left;
		font-weight: 700;
	}
	.items {
		columns: 2 18rem;
		column-gap: 1.25rem;
	}
	.items li {
		break-inside: avoid;
		padding: 0.08rem 0;
	}
	.items.short {
		columns: 3 11rem;
	}
	.what {
		color: #333;
	}
	.gear {
		columns: 2 9rem;
	}
	.write {
		border-bottom: 1px solid #999;
		height: 1.3rem;
	}
	.ledger {
		columns: 3 13rem;
		column-gap: 1.25rem;
	}
	.ledger > div {
		break-inside: avoid;
		margin-bottom: 0.4rem;
	}
	.ledger ol {
		list-style: decimal;
		padding-left: 1.6rem;
	}
	.open {
		border-bottom: 1px solid #999;
	}
	.pre {
		white-space: pre-wrap;
	}
	@media (max-width: 600px) {
		.sheet {
			padding: 0.75rem;
		}
		.weapons,
		.powers {
			display: block;
			overflow-x: auto;
		}
	}
	.written {
		display: none;
	}
	@media print {
		.written {
			display: inline;
		}
		@page {
			margin: 0.45in;
		}
		.tools,
		.now {
			display: none;
		}
		.marked {
			background: none;
		}
		.sheet {
			border: 0;
			padding: 0;
			font-size: 8.5pt;
			line-height: 1.25;
		}
		.fine {
			font-size: 7pt;
		}
		h2 {
			break-after: avoid;
		}
		.trackers,
		.band,
		.columns {
			break-inside: avoid;
		}
		.own {
			print-color-adjust: exact;
		}
	}
</style>
