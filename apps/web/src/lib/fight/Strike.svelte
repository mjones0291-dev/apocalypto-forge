<script lang="ts">
	import {
		AttackOptions,
		CALLED,
		diceFor,
		formatTrait,
		inMelee,
		isMachineGun,
		loadedIn,
		plusses,
		RANGES,
		readDamage,
		roundsFor,
		signed,
		type PlayerRequest,
		type SeenCombatant,
		type SeenMine
	} from '@sw-char/engine';

	/** A player's own attack: with what, on whom, and how. The GM sees all of it with the roll. */
	let {
		m,
		targets,
		stopped,
		ask,
		busy
	}: {
		m: SeenMine;
		/** Everyone they can see, foes first. */
		targets: SeenCombatant[];
		/** Why it can take no action now; an attack that an Edge gives is none. */
		stopped: string | undefined;
		ask: (what: PlayerRequest) => Promise<boolean>;
		busy: boolean;
	} = $props();

	type Request = Extract<PlayerRequest, { do: 'attack' }>;
	type Options = NonNullable<Request['options']>;
	type Free = NonNullable<Options['free']>;
	const FREE: [Exclude<Free, 'no'>, string][] = [
		['first-strike', 'First Strike'],
		['counterattack', 'Counterattack']
	];
	const ways = $derived<[Free, string][]>([
		...(stopped ? [] : [['no', 'An action'] as [Free, string]]),
		...FREE.filter(([k]) => m.edges[k])
	]);
	let way = $state<Free>('no');
	const free = $derived((ways.find(([k]) => k === way) ?? ways[0])?.[0] ?? 'no');

	const arms = $derived(free === 'no' ? m.arms : m.arms.filter((a) => a.skill === 'fighting'));
	let armKey = $state('');
	const arm = $derived(arms.find((a) => a.key === armKey) ?? arms[0]);
	const melee = $derived(arm?.skill === 'fighting');
	const machine = $derived(Boolean(arm && isMachineGun(arm.spec, arm.rof)));

	interface Aim {
		id: string;
		dice: number;
		range: (typeof RANGES)[number];
		cover: number;
		called: '' | Exclude<(typeof CALLED)[number], 'weapon'>;
	}
	const aimAt = (id = ''): Aim => ({ id, dice: 1, range: 'short', cover: 0, called: '' });
	let aims = $state<Aim[]>([aimAt()]);
	const targetOf = (a: Aim) => targets.find((t) => t.id === a.id) ?? targets[0];

	type Tick = {
		[K in keyof Options]-?: NonNullable<Options[K]> extends boolean ? K : never;
	}[keyof Options];
	let ticks = $state<Partial<Record<Tick, boolean>>>({});
	let rof = $state(1);
	let gang = $state(0);

	const offers = $derived<[Tick, string][]>(
		!arm
			? []
			: melee
				? [
						...(free === 'no' ? ([['wild', 'Wild Attack, +2']] as [Tick, string][]) : []),
						...(m.edges.frenzy && free === 'no' ? [['frenzy', 'Frenzy'] as [Tick, string]] : []),
						...(m.edges.sweep && free === 'no' ? [['sweep', 'Sweep'] as [Tick, string]] : [])
					]
				: ([
						...(arm.burst ? [['burst', 'Three-Round Burst, +1']] : []),
						...(m.edges['double-tap'] ? [['doubleTap', 'Double Tap, +1']] : []),
						...(m.edges['rapid-fire'] ? [['rapidFire', 'Rapid Fire']] : []),
						...(arm.rof > 1 && arm.skill === 'shooting' ? [['suppress', 'Suppressive fire']] : []),
						...(/^1[–-]3d6$/.test(arm.damage)
							? [
									['slugs', 'Slugs'],
									['barrels', 'Both barrels']
								]
							: []),
						['close', 'Target within reach'],
						['engaged', 'Another foe within reach']
					] as [Tick, string][])
	);
	const more = $derived<[Tick, string][]>([
		['otherHand', 'Off hand'],
		...(melee
			? ([['twoWeapons', 'Two weapons, +1']] as [Tick, string][])
			: ([
					['scope', 'Scope'],
					['sight', 'Red dot or laser'],
					...(machine ? [] : [['bipod', 'Bipod or tripod']]),
					['unstable', 'Unstable platform, −2']
				] as [Tick, string][]))
	]);
	const options = $derived({
		...Object.fromEntries([...offers, ...more].flatMap(([k]) => (ticks[k] ? [[k, true]] : []))),
		...(machine && ticks.bipod ? { bipod: true } : {}),
		rof: arm && !melee && !ticks.burst ? Math.min(Math.max(1, rof), arm.rof) : 1,
		gang,
		free
	} satisfies Options);
	const full = $derived(AttackOptions.parse(options));
	const near = $derived(Boolean(arm && inMelee(arm, full)));
	const template = $derived(
		arm ? (readDamage(arm.damage).template ?? (full.suppress ? 'MBT' : undefined)) : undefined
	);
	const dice = $derived(arm ? diceFor(arm, full) : 1);
	const rows = $derived(template || (dice === 1 && !full.sweep) ? aims.slice(0, 1) : aims);
	const shared = $derived(rows.length > 1 && !full.sweep);

	const gun = $derived(arm?.gun ? m.profile.gear.guns.find((g) => g.key === arm.gun) : undefined);
	const rounds = $derived(arm ? roundsFor(arm, full) : 0);
	const loaded = $derived(gun ? loadedIn(m.state, gun).loaded : 0);

	/** Whoever is not aimed at yet. */
	const spare = $derived(targets.find((t) => !rows.some((a) => targetOf(a)?.id === t.id)));

	async function roll() {
		if (!arm) return;
		const at = rows.map((a) => ({
			id: targetOf(a)!.id,
			dice: full.sweep || template ? 1 : shared ? a.dice : dice,
			...(near ? {} : { range: a.range, cover: a.cover }),
			...(a.called ? { called: a.called } : {})
		}));
		const done = await ask({ do: 'attack', arm: arm.key, at, options });
		if (!done) return;
		// What is done only now and then is not left on for the next.
		ticks = {
			...ticks,
			wild: false,
			frenzy: false,
			sweep: false,
			rapidFire: false,
			suppress: false,
			engaged: false
		};
		aims = [{ ...aims[0]!, called: '' }];
		way = 'no';
	}

	const RANGE_NAMES = ['Short', 'Medium, −2', 'Long, −4', 'Extreme, −8'];
	const COVER: [number, string][] = [
		[0, 'No cover'],
		[-2, 'Light cover, −2'],
		[-4, 'Medium cover, −4'],
		[-6, 'Heavy cover, −6'],
		[-8, 'Near total, −8']
	];
	const PARTS: [Exclude<Aim['called'], ''>, string][] = [
		['arm', 'At the arm, −2'],
		['leg', 'At the leg, −2'],
		['hand', 'At the hand, −4'],
		['head', 'At the head, −4'],
		['face', 'At the face, −5'],
		['vitals', 'At the vitals, −4']
	];
</script>

{#if ways.length && arm && targets.length}
	<div class="strike" role="group" aria-label="Attack with {m.name}">
		<h3>Attack</h3>
		{#if ways.length > 1 || free !== 'no'}
			<label>
				As
				<select value={free} onchange={(e) => (way = e.currentTarget.value as Free)}>
					{#each ways as [k, name] (k)}<option value={k}>{name}</option>{/each}
				</select>
			</label>
		{/if}
		<label class="wide">
			With
			<select value={arm.key} onchange={(e) => (armKey = e.currentTarget.value)}>
				{#each arms as a (a.key)}
					<option value={a.key}>
						{a.name}: {formatTrait(a.die)}{a.penalties.length
							? ` ${signed(plusses(a.penalties))}`
							: ''}, damage {a.damage}{a.ap ? `, AP ${a.ap}` : ''}
					</option>
				{/each}
			</select>
		</label>
		{#if arm.notes}<p class="muted">{arm.notes}</p>{/if}
		{#if arm.rof > 1 && !melee && !full.burst}
			<label>
				Rate of Fire
				<select bind:value={rof}>
					{#each Array.from({ length: arm.rof }, (_, i) => i + 1) as n (n)}
						<option value={n}>{n}</option>
					{/each}
				</select>
			</label>
		{/if}
		{#if machine && !arm.mountOnly}
			<label>
				Fired from
				<select
					value={ticks.bipod ? 'mount' : 'hands'}
					onchange={(e) => (ticks.bipod = e.currentTarget.value === 'mount')}
				>
					<option value="hands">The hands</option>
					<option value="mount">Bipod, tripod</option>
				</select>
			</label>
		{/if}
		{#if near}
			<label>
				Friends beside the target
				<select bind:value={gang}>
					{#each [0, 1, 2, 3, 4] as i (i)}
						<option value={i}>{i ? `${i}, +${i}` : 'None'}</option>
					{/each}
				</select>
			</label>
		{/if}
		{#each rows as a, i (i)}
			<div class="aim">
				<select
					aria-label="Target"
					value={targetOf(a)?.id}
					onchange={(e) => (a.id = e.currentTarget.value)}
				>
					{#each targets as t (t.id)}
						<option value={t.id}>{t.name}{t.down ? ' (down)' : ''}</option>
					{/each}
				</select>
				{#if shared}
					<select aria-label="Dice on this target" bind:value={a.dice}>
						{#each Array.from({ length: dice }, (_, k) => k + 1) as n (n)}
							<option value={n}>{n} {n === 1 ? 'die' : 'dice'}</option>
						{/each}
					</select>
				{/if}
				{#if !near}
					<select aria-label="Range" bind:value={a.range}>
						{#each RANGES as r, k (r)}<option value={r}>{RANGE_NAMES[k]}</option>{/each}
					</select>
					<select aria-label="Cover" bind:value={a.cover}>
						{#each COVER as [n, name] (n)}<option value={n}>{name}</option>{/each}
					</select>
				{/if}
				<select aria-label="Called Shot" bind:value={a.called}>
					<option value="">No Called Shot</option>
					{#each PARTS as [k, name] (k)}<option value={k}>{name}</option>{/each}
				</select>
				{#if i > 0}
					<button type="button" class="link" onclick={() => aims.splice(i, 1)}>Remove</button>
				{/if}
			</div>
		{/each}
		{#if !template && spare && (full.sweep || dice > rows.length)}
			<button type="button" class="link" onclick={() => aims.push(aimAt(spare.id))}>
				Another target
			</button>
		{/if}
		<div class="ticks">
			{#each offers as [k, name] (k)}
				<label class="tick"><input type="checkbox" bind:checked={ticks[k]} /> {name}</label>
			{/each}
		</div>
		<details>
			<summary>
				More <span class="muted">
					{more
						.filter(([k]) => ticks[k])
						.map(([, name]) => name)
						.join(', ')}
				</span>
			</summary>
			<div class="ticks">
				{#each more as [k, name] (k)}
					<label class="tick"><input type="checkbox" bind:checked={ticks[k]} /> {name}</label>
				{/each}
			</div>
		</details>
		<button type="button" disabled={busy || (Boolean(gun) && loaded < rounds)} onclick={roll}>
			Roll the attack
		</button>
		{#if gun}
			<span class={{ muted: loaded >= rounds, warn: loaded < rounds }}>
				Takes {rounds} of the {loaded} loaded.
			</span>
		{/if}
		<p class="muted">
			{template
				? 'Aim at one. The GM says who else is caught.'
				: 'Wounds, light and the target’s own defenses are counted for you. If you have the Drop on it, ask the GM to roll.'}
		</p>
	</div>
{/if}

<style>
	.strike {
		margin-top: 0.75rem;
		padding: 0.6rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
	}
	.strike > :global(* + *) {
		margin-top: 0.5rem;
	}
	h3 {
		margin: 0;
		font-size: 1.05rem;
	}
	label {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.6rem;
		align-items: center;
		margin: 0;
	}
	select {
		width: auto;
		max-width: 100%;
		font-weight: 400;
	}
	.wide select {
		flex: 1 1 12rem;
		min-width: 0;
	}
	.aim,
	.ticks {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.75rem;
		align-items: center;
	}
	.aim select {
		flex: 1 1 8rem;
		min-width: 0;
	}
	.tick {
		display: inline-flex;
		flex-wrap: nowrap;
		font-weight: 400;
		min-height: 2rem;
	}
	.tick input {
		width: auto;
	}
	button {
		min-height: 2.5rem;
	}
	summary {
		cursor: pointer;
	}
	p {
		margin-bottom: 0;
	}
	.warn {
		color: var(--accent);
		font-weight: 600;
	}
</style>
