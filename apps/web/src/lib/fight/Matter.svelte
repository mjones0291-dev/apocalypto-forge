<script lang="ts">
	import {
		breaks,
		damageMods,
		damageText,
		fighterKey,
		hasTrait,
		isOut,
		outcomeOf,
		plusText,
		rollText,
		soakMods,
		unsettled,
		type AttackMatter,
		type Combatant,
		type Fight,
		type Matter,
		type Plus,
		type RollInput,
		type Shot,
		type TableDice
	} from '@sw-char/engine';
	import Mods from './Mods.svelte';
	import Reminders from './Reminders.svelte';

	/** The attack or roll being worked through: rerolls, damage, Soak, and what comes of it. */
	let { f, m, ask, busy }: { f: Fight; m: Matter; ask: (what: RollInput) => void; busy: boolean } =
		$props();

	const who = (id: string) => f.combatants.find((c) => c.id === id);
	const name = (id: string) => who(id)?.name ?? 'someone who left';
	const live = $derived(unsettled(m));

	/** Who can pay a Benny for this combatant's roll. */
	const payers = (id: string) => {
		const c = who(id);
		if (!c) return [];
		return [
			...(c.state.bennies ? [{ id: c.id, text: `a Benny (${c.state.bennies})` }] : []),
			...(c.profile.kind !== 'pc' && f.pool ? [{ id: 'pool', text: `a GM Benny (${f.pool})` }] : [])
		];
	};

	let byHand = $state(false);
	let flip = $state<string[]>([]);
	let extra = $state<Plus[]>([]);
	/** Totals and table dice typed in, kept by what they are for. */
	let typed = $state<Record<string, number | null>>({});
	const typedOf = (key: string) => (byHand ? (typed[key] ?? undefined) : undefined);
	const trait = (key: string) => {
		const [die, wild] = [typedOf(`${key}:die`), typedOf(`${key}:wild`)];
		return die === undefined && wild === undefined
			? {}
			: { typed: { ...(die ? { dice: [die] } : {}), ...(wild ? { wild } : {}) } };
	};
	const table = (): { typed?: TableDice } => {
		const keys = ['injury', 'part', 'plate', 'shield', 'table'] as const;
		const got = keys.flatMap((k) => {
			const n = typedOf(k);
			return n ? [[k, n] as const] : [];
		});
		return got.length ? { typed: Object.fromEntries(got) } : {};
	};
	/** Counts what has been sent, so that the modifiers start afresh each time. */
	let round = $state(0);
	function send(what: RollInput) {
		round++;
		ask($state.snapshot(what) as RollInput);
		[typed, flip, extra] = [{}, [], []];
	}

	// ---- an attack ------------------------------------------------------------------

	const attack = $derived(m.kind === 'attack' ? m : undefined);
	const early = $derived(
		m.kind === 'attack'
			? !m.shots.some((s) => s.damage || s.done) && !m.area?.caught
			: m.done === undefined
	);
	const indexed = $derived((attack?.shots ?? []).map((s, i) => ({ s, i })));
	const toRoll = $derived(indexed.filter(({ s }) => !s.done && !s.damage && s.raises >= 0));
	const toTake = $derived(indexed.filter(({ s }) => !s.done && s.damage));
	const mishap = $derived(attack?.mishaps[0]);

	let under = $state<string[]>([]);
	let evade = $state(false);

	let behind = $state(false);
	let armor = $state<number | null>(null);
	let obstacle = $state<number | null>(null);
	let ballistic = $state('');
	let sure = $state('');
	const blow = $derived({
		behind,
		...(armor === null ? {} : { armor }),
		...(obstacle === null ? {} : { obstacle }),
		...(ballistic ? { ballistic: ballistic === 'yes' } : {})
	});
	const readyFor = (s: Shot) => {
		const t = who(s.to);
		return Boolean(t && f.fighters[fighterKey(t)]);
	};
	const hits = $derived(
		attack
			? toRoll.filter(({ s }) => readyFor(s)).flatMap(({ s }) => damageMods(f, attack, s, blow))
			: []
	);
	const proof = $derived(
		toRoll.some(({ s }) => {
			const t = who(s.to);
			const x = t && f.fighters[fighterKey(t)];
			return Boolean(x && hasTrait(x, 'invulnerability'));
		})
	);
	const damageAsk = (shots: number[]): RollInput => ({
		type: 'damage',
		shots,
		...blow,
		...(sure ? { sure: sure === 'yes' } : {}),
		flip,
		extra,
		...(byHand ? { typed: shots.map((i) => typed[`damage:${i}`] ?? null) } : {})
	});
	function rollDamage(shots: number[]) {
		send(damageAsk(shots));
		[behind, armor, obstacle, ballistic, sure] = [false, null, null, '', ''];
	}

	const result = (s: Shot) => {
		const t = who(s.to);
		const x = t && f.fighters[fighterKey(t)];
		if (!t || !x || !s.damage) return { text: '', left: 0 };
		if (s.item)
			return {
				text: breaks(s)
					? `${s.item.name} breaks`
					: `${s.item.name} holds, and takes a Strength roll of ${s.damage.total} to keep`,
				left: 0
			};
		const o = outcomeOf(s.damage, t.state, x);
		const left = Math.max(0, o.wounds - (s.soak?.removed ?? 0));
		const text = !o.shaken
			? 'no effect'
			: o.wounds && !left
				? 'all of it Soaked'
				: left
					? t.state.wounds + left > t.profile.maxWounds
						? `${left} ${left === 1 ? 'Wound' : 'Wounds'}: brought down`
						: `${left} ${left === 1 ? 'Wound' : 'Wounds'}`
					: 'Shaken';
		return { text, left };
	};
	const fate = (s: Shot) =>
		s.done
			? s.done
			: s.evaded
				? `got clear with ${s.evaded}`
				: s.raises < 0
					? s.cover
						? 'stopped by the cover'
						: 'a miss'
					: s.raises
						? s.raises === 1
							? 'a hit with a raise'
							: `a hit with ${s.raises} raises`
						: 'a hit';
	const friends = (s: Shot) =>
		f.combatants.filter(
			(c) => c.id !== s.to && c.side === who(s.to)?.side && !isOut(c.state, c.profile)
		);
	const warrior = (c: Combatant | undefined) => {
		const x = c && f.fighters[fighterKey(c)];
		return x && hasTrait(x, 'holy-unholy-warrior') ? Math.min(4, c.state.powerPoints) : 0;
	};
	let pp = $state(0);
	const rolls = $derived(
		m.kind === 'attack'
			? m.rolls.map((r) => ({ ...r, id: r.by, what: name(r.by), sum: '' }))
			: m.rolls.map((r) => ({
					...r,
					id: r.who[0]!,
					what: `${r.who.map(name).join(', ')}: ${r.name}`,
					sum: `${r.total}${r.mods.length ? ` (${plusText(r.mods)})` : ''}${r.tn === 4 ? '' : ` against ${r.tn}`}, ${
						r.roll.crit ? 'a Critical Failure' : r.raises < 0 ? 'a failure' : verdict(r.raises)
					}`
				}))
	);
	const verdict = (raises: number) =>
		raises ? `a success with ${raises === 1 ? 'a raise' : `${raises} raises`}` : 'a success';
	const answers = $derived(m.kind === 'check' ? (m.against ?? []) : []);
	const dies = $derived(
		m.kind === 'check' && ['fear', 'incapacitated'].includes(m.as) && m.done === undefined
	);
	const plate = (a: AttackMatter) => a.shots.some((s) => s.damage?.plate && !s.done);
</script>

{#snippet box(key: string, label: string, max = 500)}
	<label class="tick">
		{label}
		<input
			type="number"
			min="1"
			{max}
			value={typed[key] ?? null}
			oninput={(e) => {
				const n = e.currentTarget.valueAsNumber;
				typed[key] = Number.isInteger(n) ? n : null;
			}}
		/>
	</label>
{/snippet}

{#snippet again(i: number, id: string, crit: boolean, against: boolean)}
	{#if early && !crit}
		<span class="buttons">
			{#if byHand}
				{@render box(`again:${against}:${i}:die`, 'die')}
				{#if who(id)?.profile.wildCard}{@render box(`again:${against}:${i}:wild`, 'Wild Die')}{/if}
			{/if}
			{#each [...payers(id), { id: 'free', text: 'an Edge, free' }] as p (p.id)}
				<button
					type="button"
					class="secondary"
					disabled={busy}
					onclick={() =>
						send({
							type: 'reroll',
							roll: i,
							against,
							paidBy: p.id,
							...trait(`again:${against}:${i}`)
						})}
				>
					Reroll: {p.text}
				</button>
			{/each}
			{#if !against && who(id)?.state.conviction}
				<button
					type="button"
					class="secondary"
					disabled={busy}
					onclick={() => send({ type: 'conviction', roll: i })}
				>
					Conviction, +d6
				</button>
			{/if}
		</span>
	{/if}
{/snippet}

<section class="card matter" aria-label="The roll on the table">
	<div class="top">
		<h2>{m.title}</h2>
		<label class="tick"><input type="checkbox" bind:checked={byHand} /> Type the dice</label>
		<button
			type="button"
			class="link"
			disabled={busy}
			onclick={() => send({ type: 'close' })}
			title={live ? 'Leave whatever has not been decided' : undefined}
		>
			{live ? 'Close without settling' : 'Put away'}
		</button>
	</div>

	{#each rolls as r, i (i)}
		<div class="roll">
			<p>
				<strong>{r.what}</strong>
				{r.sum} <span class="muted">{rollText(r.roll)}</span>
				{#if m.kind === 'attack' && r.roll.crit}<strong class="error">Critical Failure</strong>{/if}
			</p>
			{@render again(i, r.id, r.roll.crit, false)}
		</div>
		{#if answers[i]}
			<div class="roll">
				<p>
					<strong>{name(answers[i].who[0]!)}: {answers[i].name}</strong>
					{answers[i].total}{answers[i].mods.length ? ` (${plusText(answers[i].mods)})` : ''}
					<span class="muted">{rollText(answers[i].roll)}</span>
				</p>
				{@render again(i, answers[i].who[0]!, answers[i].roll.crit, true)}
			</div>
		{/if}
	{/each}
	{#each answers.slice(rolls.length) as a, k (k)}
		<div class="roll">
			<p>
				<strong>{name(a.who[0]!)}: {a.name}</strong>
				{a.total} <span class="muted">{rollText(a.roll)}</span>
			</p>
			{@render again(rolls.length + k, a.who[0]!, a.roll.crit, true)}
		</div>
	{/each}

	{#each m.notes as n, i (i)}<p class="note">{n}</p>{/each}

	{#if attack}
		{#if mishap}
			<div class="buttons">
				{#if byHand && attack.arm.skill !== 'arcane'}{@render box('table', '2d6', 12)}{/if}
				<button
					type="button"
					disabled={busy}
					onclick={() => send({ type: 'mishap', by: mishap, ...table() })}
				>
					{attack.arm.skill === 'arcane'
						? `Backlash for ${name(mishap)}`
						: `Critical Failure table for ${name(mishap)}`}
				</button>
			</div>
		{/if}

		{#if attack.area && !attack.area.caught && (attack.area.aim.raises >= 0 || !attack.options.suppress)}
			<fieldset>
				<legend>
					{attack.options.suppress
						? 'Who is in the line of fire?'
						: `Who is under the ${attack.area.template}?`}
				</legend>
				{#each f.combatants.filter((c) => !c.state.dead) as c (c.id)}
					<label class="tick">
						<input type="checkbox" bind:group={under} value={c.id} />
						{c.name}
					</label>
				{/each}
			</fieldset>
			<div class="buttons">
				{#if !attack.options.suppress}
					<label class="tick">
						<input type="checkbox" bind:checked={evade} /> They may dive clear (Agility −2)
					</label>
				{/if}
				<button
					type="button"
					disabled={busy}
					onclick={() => {
						send({ type: 'catch', who: under, evade });
						under = [];
					}}
				>
					{under.length ? 'These are caught' : 'Nobody is'}
				</button>
			</div>
		{/if}

		{#if indexed.length}
			<ul>
				{#each indexed as { s, i } (i)}
					<li class={{ settled: Boolean(s.done) || s.raises < 0 }}>
						<p>
							<strong>{name(s.to)}</strong>
							{#if !attack.area}
								{s.total} against {s.tn}{s.mods.length ? ` (${plusText(s.mods)})` : ''}:
							{/if}
							{fate(s)}{s.done ? '.' : ''}
						</p>
						{#if s.damage && !s.done}
							<p>
								Damage {damageText(s)}: <strong>{result(s).text}</strong>{s.damage.proof
									? ', since this cannot hurt it more'
									: ''}{s.soak ? `. ${s.soak.text}` : ''}
							</p>
							<div class="buttons">
								{#if result(s).left && !s.soak?.crit}
									{#if byHand}
										{@render box(`soak:${i}:die`, 'Vigor')}
										{#if who(s.to)?.profile.wildCard}{@render box(
												`soak:${i}:wild`,
												'Wild Die'
											)}{/if}
									{/if}
									{#if warrior(who(s.to))}
										<label class="tick">
											Power Points into it
											<input type="number" min="0" max={warrior(who(s.to))} bind:value={pp} />
										</label>
									{/if}
									{#each payers(s.to) as p (p.id)}
										<button
											type="button"
											class="secondary"
											disabled={busy}
											title={plusText(
												soakMods(f, who(s.to)!, pp || 0).filter((x) => x.on && x.value)
											)}
											onclick={() => {
												send({
													type: 'soak',
													shot: i,
													paidBy: p.id,
													pp: pp || 0,
													...trait(`soak:${i}`)
												});
												pp = 0;
											}}
										>
											Soak: {p.text}
										</button>
									{/each}
								{/if}
								{#each payers(s.by) as p (p.id)}
									<button
										type="button"
										class="secondary"
										disabled={busy}
										onclick={() =>
											send({
												type: 'redamage',
												shot: i,
												paidBy: p.id,
												...(typedOf(`damage:${i}`) ? { typed: typedOf(`damage:${i}`) } : {})
											})}
									>
										Reroll damage: {p.text}
									</button>
								{/each}
								{#if byHand}{@render box(`damage:${i}`, 'damage dice')}{/if}
								{#if who(s.by)?.state.conviction}
									<button
										type="button"
										class="secondary"
										disabled={busy}
										onclick={() => send({ type: 'conviction', shot: i })}
									>
										Conviction, +d6
									</button>
								{/if}
							</div>
						{:else if !s.done && s.raises >= 0 && byHand}
							{@render box(`damage:${i}`, 'damage dice, added up')}
						{/if}
						{#if !s.done && s.raises < 0 && s.cover && !s.evaded}
							<div class="buttons">
								<label class="tick">
									Armor of the cover
									<input type="number" min="0" max="30" bind:value={obstacle} />
								</label>
								<button
									type="button"
									class="secondary"
									disabled={busy || obstacle === null}
									onclick={() => rollDamage([i])}
								>
									Fire through it
								</button>
							</div>
						{/if}
						{#if !s.done && s.raises >= 0}
							<div class="buttons">
								{#if s.damage}
									<button
										type="button"
										class={{ secondary: toTake.length > 1 }}
										disabled={busy}
										onclick={() => send({ type: 'take', shots: [i], ...table() })}
									>
										{toTake.length > 1 ? 'Take this one' : 'Take it'}: {result(s).text}
									</button>
								{/if}
								<button
									type="button"
									class="link"
									disabled={busy}
									onclick={() => send({ type: 'waive', shots: [i] })}
								>
									Let it go
								</button>
								{#if friends(s).length && !s.item}
									<select
										aria-label="Someone else takes the blow meant for {name(s.to)}"
										value=""
										disabled={busy}
										onchange={(e) => send({ type: 'swap', shot: i, to: e.currentTarget.value })}
									>
										<option value="" disabled>Someone else takes it…</option>
										{#each friends(s) as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
									</select>
								{/if}
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		{#if toRoll.length}
			<div class="stage">
				{#key round}<Mods mods={hits} bind:flip bind:extra />{/key}
				<Reminders
					{f}
					who={toRoll.flatMap(({ s }) => {
						const [a, b] = [who(s.by), who(s.to)];
						return [
							...(a ? [{ c: a, at: ['damage' as const] }] : []),
							...(b ? [{ c: b, at: ['hurt' as const] }] : [])
						];
					})}
				/>
				<details>
					<summary>Armor and what it goes through</summary>
					<div class="buttons">
						<label class="tick"><input type="checkbox" bind:checked={behind} /> From behind</label>
						<label class="tick">
							Armor there, if not the sheet's
							<input type="number" min="0" max="60" bind:value={armor} />
						</label>
						<label class="tick">
							Armor of an obstacle
							<input type="number" min="0" max="30" bind:value={obstacle} />
						</label>
						<label class="tick">
							Ballistic armor
							<select bind:value={ballistic}>
								<option value="">as the sheet says</option>
								<option value="yes">yes</option>
								<option value="no">no</option>
							</select>
						</label>
					</div>
				</details>
				{#if proof}
					<label class="tick">
						Can this Wound the Invulnerable?
						<select bind:value={sure}>
							<option value="">as the sheet says</option>
							<option value="yes">yes</option>
							<option value="no">no</option>
						</select>
					</label>
				{/if}
				<button type="button" disabled={busy} onclick={() => rollDamage(toRoll.map((x) => x.i))}>
					Roll damage{toRoll.length > 1 ? ` for ${toRoll.length} hits` : ''}
				</button>
			</div>
		{/if}

		{#if toTake.length}
			<div class="stage">
				<Reminders
					{f}
					who={toTake.flatMap(({ s }) => {
						const c = who(s.to);
						return c ? [{ c, at: ['soak' as const, 'down' as const] }] : [];
					})}
				/>
				<div class="buttons">
					{#if byHand && toTake.some(({ s }) => !s.item)}
						{@render box('injury', 'Injury Table, 2d6', 12)}
						{@render box('part', 'its d6', 6)}
						{#if plate(attack)}{@render box('plate', 'plate, d6', 6)}{/if}
						{@render box('shield', 'shield or armor, d6', 6)}
					{/if}
					{#if toTake.length > 1}
						<button
							type="button"
							disabled={busy}
							onclick={() => send({ type: 'take', shots: toTake.map((x) => x.i), ...table() })}
						>
							Take all {toTake.length}
						</button>
					{/if}
				</div>
			</div>
		{/if}
	{:else if m.kind === 'check'}
		{#if m.done !== undefined}
			<p><strong>{m.done}</strong></p>
		{:else}
			<div class="buttons">
				{#if byHand && m.as === 'fear'}{@render box('table', 'Fear Table, d20', 20)}{/if}
				{#if m.as !== 'trait'}
					<button
						type="button"
						disabled={busy}
						onclick={() => send({ type: 'accept', ...table() })}
					>
						{dies ? 'See what comes of it' : 'Accept it'}
					</button>
				{/if}
			</div>
		{/if}
	{/if}
</section>

<style>
	.matter {
		margin-bottom: 1rem;
		border: 2px solid var(--ink);
		background: #fffdf8;
		scroll-margin-top: 10.5rem;
	}
	.matter > :global(* + *) {
		margin-top: 0.6rem;
	}
	.top,
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.75rem;
		align-items: center;
	}
	h2 {
		flex: 1 1 14rem;
		margin: 0;
		font-size: 1.15rem;
	}
	p {
		margin: 0;
	}
	.roll,
	li {
		padding-top: 0.5rem;
		border-top: 1px solid var(--rule);
	}
	.roll .buttons,
	li .buttons {
		margin-top: 0.35rem;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li + li {
		margin-top: 0.5rem;
	}
	.settled {
		color: var(--muted);
	}
	.note {
		padding-left: 0.6rem;
		border-left: 3px solid var(--warn);
	}
	.stage {
		padding-top: 0.6rem;
		border-top: 1px solid var(--rule);
	}
	/* With one hit to take there may be nothing more to say here. */
	.stage:not(:has(:global(:not(.buttons)))) {
		display: none;
	}
	.stage > :global(* + *) {
		margin-top: 0.5rem;
	}
	fieldset {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.75rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
	}
	.tick {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
		margin: 0;
		font-weight: 400;
	}
	.tick input,
	select {
		width: auto;
		max-width: 100%;
	}
	input[type='number'] {
		width: 4.5rem;
		padding: 0.25rem 0.4rem;
	}
	.buttons button:not(.link) {
		padding: 0.35rem 0.8rem;
	}
	summary {
		cursor: pointer;
	}
	details .buttons {
		margin-top: 0.4rem;
	}
</style>
