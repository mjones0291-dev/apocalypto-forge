<script lang="ts">
	import {
		actsOf,
		attackCost,
		cannotAct,
		checkCost,
		isCounted,
		activeMods,
		attackerMods,
		canHurt,
		AttackOptions,
		CALLED,
		cannotAttack,
		castMods,
		CheckAsk,
		checkMods,
		diceFor,
		finishDoubts,
		formatTrait,
		gearName,
		fighterKey,
		hasTrait,
		held,
		inMelee,
		isAttribute,
		isMachineGun,
		isOut,
		isShot,
		lightName,
		lightNote,
		LIGHTS,
		loadedIn,
		magsFor,
		magsText,
		membersOf,
		plusses,
		POWERS,
		pushesWith,
		RANGES,
		readDamage,
		resistMods,
		resistsWith,
		roundsFor,
		signed,
		SKILLS,
		Target,
		targetMods,
		targetNumber,
		TRAIT_FOR,
		traitNameOf,
		UNARMED,
		type Combatant,
		type Fight,
		type Plus,
		type Purpose,
		type RollInput,
		type TypedRoll
	} from '@sw-char/engine';
	import Dice from './Dice.svelte';
	import Mods from './Mods.svelte';
	import Reminders from './Reminders.svelte';

	/** What one combatant does: attack, use a power, or roll for something else. */
	let {
		f,
		c,
		ask,
		busy
	}: { f: Fight; c: Combatant; ask: (what: RollInput) => void; busy: boolean } = $props();

	const x = $derived(f.fighters[fighterKey(c)]!);
	type Tab = 'attack' | 'power' | 'roll';
	let tab = $state<Tab>('attack');
	const id = $props.id();

	/** Everyone who can be aimed at: foes first, and those still up before those who are down. */
	const others = $derived(
		f.combatants
			.filter((t) => t.id !== c.id && !t.state.dead)
			.sort(
				(a, b) =>
					Number(a.side === c.side) - Number(b.side === c.side) ||
					Number(isOut(a.state, a.profile)) - Number(isOut(b.state, b.profile))
			)
	);
	/** The rest of its group, if they are the same and still up. */
	const band = $derived(
		membersOf(f, c.unit).filter(
			(m) => m.characterId === c.characterId && !m.profile.wildCard && !isOut(m.state, m.profile)
		)
	);
	let together = $state(false);
	const by = $derived(together && band.length > 1 ? band : [c]);

	let flip = $state<string[]>([]);
	let extra = $state<Plus[]>([]);
	let byHand = $state(false);
	let typed = $state<TypedRoll[]>([]);
	let typedAgainst = $state<TypedRoll[]>([]);
	const hand = (list: TypedRoll[], n: number) =>
		byHand ? Array.from({ length: n }, (_, i) => $state.snapshot(list[i]) ?? {}) : undefined;
	/** Counts the rolls made, so that the modifiers start afresh for each. */
	let round = $state(0);
	function clear() {
		round++;
		[flip, extra, typed, typedAgainst] = [[], [], [], []];
	}
	/** Send it, and start afresh: nothing carries over unseen to the next roll. */
	function send(what: RollInput) {
		ask($state.snapshot(what) as RollInput);
		light = null;
		clear();
	}

	// ---- attacks -------------------------------------------------------------------

	interface Aim {
		id: string;
		dice: number;
		range: (typeof RANGES)[number];
		cover: number;
		called: '' | (typeof CALLED)[number];
		/** Which of its weapons, for a Called Shot at one. */
		item: string;
		drop: boolean;
		unarmed: boolean;
	}
	const aimAt = (to = ''): Aim => ({
		id: to,
		dice: 1,
		range: 'short',
		cover: 0,
		called: '',
		item: '',
		drop: false,
		unarmed: false
	});
	let armKey = $state('');
	const arm = $derived(x.arms.find((a) => a.key === armKey) ?? x.arms[0]!);
	let aims = $state<Aim[]>([aimAt()]);
	const foe = $derived(others.find((t) => t.side !== c.side) ?? others[0]);
	const targetOf = (a: Aim) => others.find((t) => t.id === a.id) ?? foe;
	/** What a target could be made to drop. */
	const inHand = (t: Combatant | undefined) => {
		const y = t && f.fighters[fighterKey(t)];
		return t && y ? held(y, t) : [];
	};
	const itemOf = (a: Aim) => {
		const things = inHand(targetOf(a));
		return (things.find((w) => w.gear === a.item) ?? things[0])?.gear;
	};
	/** The part aimed at, as the rules want it: a weapon has to be named. */
	const calledOf = (a: Aim) => {
		const item = a.called === 'weapon' ? itemOf(a) : undefined;
		if (!a.called || (a.called === 'weapon' && !item)) return {};
		return { called: a.called, ...(item ? { item } : {}) };
	};

	type Tick = {
		[K in keyof AttackOptions]-?: AttackOptions[K] extends boolean ? K : never;
	}[keyof AttackOptions];
	let ticks = $state<Partial<Record<Tick, boolean>>>({});
	/** Until the GM says otherwise it has moved as its player said. */
	const ticked = (k: Tick): boolean => {
		const how = actsOf(c).move;
		return ticks[k] ?? (k === 'running' ? how === 'ran' : k === 'moved' ? Boolean(how) : false);
	};
	let rof = $state(1);
	/** For the next roll; until it is chosen, as many as were declared. */
	let chosen = $state<number | null>(null);
	const actions = $derived(chosen ?? actsOf(c).of);
	const counted = $derived(isCounted(f, c));
	/** What the GM is told before a roll that this turn has no action left for. It never stops one. */
	const tooMany = (who: Combatant[], cost: number) => {
		for (const m of cost && counted ? who : []) {
			const [why, a] = [cannotAct(m.state), actsOf(m)];
			if (why)
				return `${m.name} is ${m.state.shaken && !m.state.stunned ? 'Shaken' : 'not up to it'}, and has only free actions.`;
			if (a.spent + cost > Math.max(actions, cost))
				return `${m.name} has used ${a.spent} of ${a.of} ${a.of === 1 ? 'action' : 'actions'}, and this takes ${cost}.`;
		}
		return '';
	};
	/** For the next roll alone; otherwise it is made in the fight's light. */
	let light = $state<number | null>(null);
	const lit = $derived(light === null ? {} : { light });
	const dark = $derived(lightNote(light ?? f.light));
	let gang = $state(0);
	let speed = $state(0);
	let free = $state<AttackOptions['free']>('no');

	const melee = $derived(arm.skill === 'fighting');
	const gun = $derived(arm.gun ? c.profile.gear.guns.find((g) => g.key === arm.gun) : undefined);
	const machine = $derived(isMachineGun(arm.spec, arm.rof));
	const isShotgun = $derived(/^1[–-]3d6$/.test(arm.damage));
	const has = (...ids: Parameters<typeof hasTrait>[1][]) => ids.some((i) => hasTrait(x, i));

	/** What can be ticked for this weapon in these hands. */
	const offers = $derived<[Tick, string][]>([
		...(melee
			? ([
					['wild', 'Wild Attack'],
					...(has('frenzy', 'improved-frenzy') ? [['frenzy', 'Frenzy']] : []),
					...(has('sweep', 'improved-sweep') ? [['sweep', 'Sweep']] : []),
					['twoWeapons', 'Two weapons']
				] as [Tick, string][])
			: ([
					...(arm.burst ? [['burst', 'Three-Round Burst']] : []),
					...(has('double-tap') ? [['doubleTap', 'Double Tap']] : []),
					...(has('rapid-fire', 'improved-rapid-fire') ? [['rapidFire', 'Rapid Fire']] : []),
					...(arm.rof > 1 && arm.skill === 'shooting' ? [['suppress', 'Suppressive fire']] : []),
					...(isShotgun
						? [
								['slugs', 'Slugs'],
								['barrels', 'Both barrels']
							]
						: []),
					['close', 'Target within reach'],
					['engaged', 'Foe within reach'],
					...(machine ? [['moved', 'Moved this turn']] : [])
				] as [Tick, string][]))
	]);
	const more = $derived<[Tick, string][]>([
		['running', 'Running'],
		['otherHand', 'Off hand'],
		['draw', 'Drawing it now'],
		...(melee
			? []
			: ([
					...(machine ? [] : [['moved', 'Moved this turn']]),
					['scope', 'Scope'],
					['sight', 'Red dot or laser'],
					...(machine ? [] : [['bipod', 'Bipod or tripod']]),
					['unstable', 'Unstable platform']
				] as [Tick, string][]))
	]);
	const options = $derived(
		AttackOptions.parse({
			...Object.fromEntries([...offers, ...more].map(([k]) => [k, ticked(k)] as const)),
			bipod: !melee && Boolean(ticks.bipod),
			aim: !melee && c.posture.includes('aim'),
			rof: Math.min(Math.max(1, rof || 1), arm.rof),
			actions,
			...lit,
			gang,
			speed: -Math.abs(speed || 0),
			free
		})
	);
	const template = $derived(
		readDamage(arm.damage).template ?? (options.suppress ? 'MBT' : undefined)
	);
	const dice = $derived(diceFor(arm, options));
	const rows = $derived(template || (dice === 1 && !options.sweep) ? aims.slice(0, 1) : aims);
	const at = $derived(
		rows.flatMap((a) => {
			const t = targetOf(a);
			return t
				? [
						Target.parse({
							id: t.id,
							dice: rows.length === 1 && !options.sweep && !template ? dice : a.dice,
							range: a.range,
							cover: a.cover,
							drop: a.drop,
							unarmed: a.unarmed,
							...calledOf(a)
						})
					]
				: [];
		})
	);
	const own = $derived(attackerMods(f, c, arm, options));
	/** How the roll stands against each target: what is added, and what has to be reached. */
	const lines = $derived(
		at.map((t) => {
			const y = f.combatants.find((o) => o.id === t.id)!;
			const ready = Boolean(f.fighters[fighterKey(y)]);
			const mods = ready ? targetMods(f, c, y, arm, options, t) : [];
			return {
				y,
				ready,
				mods,
				total: plusses(activeMods([...own, ...mods], flip, extra)),
				tn: !ready ? 0 : template ? 4 : targetNumber(f, y, arm, options, t, flip)
			};
		})
	);
	const stops = $derived(
		lines.find((l) => !l.ready)
			? `Take ${lines.find((l) => !l.ready)!.y.name}'s sheet again first.`
			: by.map((m) => cannotAttack(f, m, arm, options)).find(Boolean)
	);
	const spent = $derived(roundsFor(arm, options));
	function roll() {
		send({
			type: 'attack',
			by: by.map((m) => m.id),
			arm: arm.key,
			at,
			options,
			flip,
			extra,
			typed: hand(typed, by.length)
		});
		ticks = { ...ticks, frenzy: false, sweep: false, suppress: false, engaged: false, draw: false };
		aims = [{ ...aims[0]!, called: '', drop: false }];
		free = 'no';
		chosen = null;
	}

	// ---- powers ----------------------------------------------------------------------

	const magic = $derived(x.caster);
	let powerId = $state('');
	const power = $derived(magic?.powers.find((p) => p.id === powerId) ?? magic?.powers[0]);
	const rule = $derived(power ? POWERS[power.id] : undefined);
	let cost = $state(1);
	let place = $state(0);
	let military = $state(false);
	let harm = $state('');
	let ap = $state(0);
	let on = $state<string[]>([]);
	let condition = $state('');
	let turns = $state<number | null>(null);
	let resist = $state('');
	let save = $state(false);
	const number = (text: string) => Number(/^\d+/.exec(text)?.[0] ?? 0);
	function choosePower(next: string) {
		powerId = next;
		const p = magic?.powers.find((o) => o.id === next);
		if (!p) return;
		const r = POWERS[next];
		cost = number(p.pp) || 1;
		harm = r?.damage ?? '';
		ap = 0;
		condition = '';
		turns = /^\d+(\/|$)/.test(p.duration) ? number(p.duration) : null;
		resist = r?.resist ?? '';
		save = r?.save ?? false;
		on = [];
		clear();
	}
	const short = $derived(Math.max(0, (cost || 0) - c.state.powerPoints));
	/** Whom a damaging power is aimed at: one place for a template, or a bolt for each. */
	const struck = $derived(
		(readDamage(harm).template ? aims.slice(0, 1) : aims).flatMap((a) => {
			const t = targetOf(a);
			return t
				? [
						Target.parse({
							id: t.id,
							cover: a.cover,
							drop: a.drop,
							...calledOf(a)
						})
					]
				: [];
		})
	);
	const castAsk = $derived({
		type: 'cast' as const,
		by: c.id,
		power: power?.id ?? '',
		cost: cost || 0,
		short,
		place,
		military,
		actions,
		...lit,
		at: harm ? struck : [],
		...(harm.trim() ? { damage: harm.trim(), ap: ap || 0 } : {}),
		on: harm ? [] : on,
		...(condition.trim() ? { condition: condition.trim() } : {}),
		...(turns ? { turns } : {}),
		...(resist ? { resist } : {}),
		save
	});
	const castList = $derived.by(() => {
		if (!magic || !power) return [];
		const mine = castMods(f, c, castAsk);
		if (!harm) return mine;
		const bolt = { ...arm, skill: 'arcane' as const, gear: undefined, notes: '' };
		return [
			...mine,
			...castAsk.at.flatMap((t) => {
				const y = f.combatants.find((o) => o.id === t.id)!;
				return f.fighters[fighterKey(y)]
					? targetMods(f, c, y, bolt, AttackOptions.parse(lit), t)
					: [];
			})
		];
	});
	function castIt() {
		send({
			...castAsk,
			flip,
			extra,
			typed: hand(typed, 1),
			...(resist ? { typedAgainst: hand(typedAgainst, on.length) } : {})
		});
		chosen = null;
	}

	// ---- every other roll -----------------------------------------------------------

	type Roll = Exclude<Purpose, 'cast'>;
	const ROLLS: [Roll, string][] = [
		['trait', 'A Trait roll'],
		['test', 'A Test'],
		['support', 'Support'],
		['fear', 'A Fear check'],
		['grapple', 'Grapple'],
		['push', 'Push'],
		['crush', 'Crush a Bound foe'],
		['free', 'Break free'],
		['heal', 'Healing'],
		['stun', 'Resist being Stunned']
	];
	/** A Finishing Move is an action, but nothing is rolled for it. */
	let as = $state<Roll | 'finish'>('trait');
	let trait = $state('athletics');
	let to = $state('');
	let effect = $state<'distracted' | 'vulnerable'>('distracted');
	let forId = $state('');
	let forTrait = $state('');
	let fear = $state<number | null>(null);
	let bare = $state(false);
	let ran = $state(false);
	/** Whether the roll takes an action, when the GM says otherwise than its purpose. */
	let act = $state<boolean | null>(null);
	/** Strength or Athletics in a Push; empty is whichever suits it better. */
	let pushing = $state('');
	let braced = $state('');
	let group = $state(false);
	let who = $state<string[]>([]);
	const NEEDS_FOE = ['test', 'grapple', 'crush', 'push', 'heal', 'free', 'fear', 'finish'];
	const many = $derived(['trait', 'fear', 'stun', 'support'].includes(as));
	const rollers = $derived(
		many && who.length
			? f.combatants.filter((o) => who.includes(o.id) || o.id === c.id)
			: together && band.length > 1
				? band
				: [c]
	);
	const allExtras = $derived(rollers.length > 1 && rollers.every((r) => !r.profile.wildCard));
	const open = $derived(['trait', 'test', 'support'].includes(as));
	const rolled = $derived(
		as === 'push'
			? pushing || pushesWith(x, c.state)
			: as === 'finish'
				? trait
				: (TRAIT_FOR[as] ?? trait)
	);
	const patient = $derived(
		f.combatants.find((o) => o.id === to) ??
			(as === 'heal' ? others.find((o) => o.side === c.side) : as === 'fear' ? undefined : foe)
	);
	/** A fight from before there were sheets in it may have a foe with none. */
	const unread = $derived(
		NEEDS_FOE.includes(as) && patient && !f.fighters[fighterKey(patient)] ? patient : undefined
	);
	const checkAsk = $derived({
		type: 'check' as const,
		who: rollers.map((r) => r.id),
		as: as === 'finish' ? ('trait' as const) : as,
		group: group && allExtras,
		...(open ? { trait } : {}),
		...(NEEDS_FOE.includes(as) && patient && !unread ? { to: patient.id } : {}),
		...(as === 'test' ? { effect } : {}),
		...(as === 'support' && forId ? { for: [forId] } : {}),
		...(as === 'support' && forTrait ? { forTrait } : {}),
		...(as === 'fear' && fear !== null ? { fear } : {}),
		...(as === 'heal' ? { bare } : {}),
		...lit,
		...(as === 'push' ? { ran, trait: rolled, ...(braced ? { resist: braced } : {}) } : {}),
		...(act === null ? {} : { act }),
		actions
	});
	const checkFull = $derived(CheckAsk.parse(checkAsk));
	const checkList = $derived([
		...checkMods(f, c, checkFull, rolled),
		...(() => {
			const answer = resistsWith(f, checkFull, rolled);
			return answer && patient && f.fighters[fighterKey(patient)]
				? resistMods(f, patient, answer, rolled, checkFull.as).map((m) => ({
						...m,
						reason: `${m.reason} (${patient.name})`
					}))
				: [];
		})()
	]);
	const answered = $derived(resistsWith(f, checkFull, rolled));
	function rollCheck() {
		const n = checkAsk.group ? 1 : rollers.length;
		send({
			...checkAsk,
			flip,
			extra,
			typed: hand(typed, n),
			...(answered ? { typedAgainst: hand(typedAgainst, n) } : {})
		});
		ran = false;
		chosen = null;
		act = null;
	}

	// ---- a Finishing Move ------------------------------------------------------------

	const lethal = $derived(x.arms.filter((a) => a.key !== UNARMED));
	let endWith = $state('');
	const ender = $derived(
		lethal.find((a) => a.key === endWith) ?? lethal.find((a) => a.key === arm.key) ?? lethal[0]
	);
	const doubts = $derived.by(() => {
		const y = patient && f.fighters[fighterKey(patient)];
		return y && ender ? finishDoubts(y, patient, ender, canHurt) : [];
	});
	const blunt = $derived(ender && cannotAttack(f, c, ender, AttackOptions.parse({})));
	/** Foes with nothing left to defend themselves with. */
	const helpless = $derived(
		others.filter(
			(t) => t.side !== c.side && (t.state.incapacitated || t.state.bound || t.state.stunned)
		)
	);
	function kill() {
		if (!patient || !ender) return;
		send({ type: 'finish', by: c.id, to: patient.id, arm: ender.key });
		// Never left pointing at whoever is next.
		[as, to] = ['trait', ''];
	}
	function finishing(t: Combatant) {
		tab = 'roll';
		clear();
		[as, to] = ['finish', t.id];
	}

	// ---- what it can shake off ------------------------------------

	const quick = $derived.by(() => {
		const s = c.state;
		const out: { text: string; what: RollInput }[] = [];
		const one = (text: string, p: Roll, more: object = {}) =>
			out.push({ text, what: { type: 'check', who: [c.id], as: p, ...more } });
		if (s.dead) return out;
		if (s.bleedingOut) one('Vigor, Bleeding Out', 'bleeding');
		if (s.shaken) {
			const all = band.filter((m) => m.state.shaken);
			if (all.length > 1)
				out.push({
					text: `Spirit for all ${all.length} who are Shaken`,
					what: { type: 'check', who: all.map((m) => m.id), as: 'unshake' }
				});
			one('Spirit, to recover from Shaken', 'unshake');
			if (s.bennies)
				out.push({
					text: `Recover from Shaken with a Benny (${s.bennies})`,
					what: { type: 'unshake', id: c.id, paidBy: c.id }
				});
			if (f.pool && c.profile.kind !== 'pc')
				out.push({
					text: `Recover from Shaken with a GM Benny (${f.pool})`,
					what: { type: 'unshake', id: c.id, paidBy: 'pool' }
				});
		}
		if (s.stunned) one('Vigor, to recover from Stunned', 'unstun');
		if ((s.wounds || s.incapacitated) && x.traits.some((t) => t.id.startsWith('regeneration-fast')))
			one('Vigor, to regenerate', 'regenerate');
		for (const [key, fault] of Object.entries(s.faults))
			if (fault === 'jammed')
				one(`Shooting, to clear ${gearName(key)}`, 'unjam', { gear: key, actions });
		for (const [key, n] of Object.entries(c.gained))
			if (n) one(`Hasty Repair of ${gearName(key)}`, 'patch', { gear: key, actions });
		return out;
	});

	const COVER: [number, string][] = [
		[0, 'No cover'],
		[-2, 'Light cover, −2'],
		[-4, 'Medium cover, −4'],
		[-6, 'Heavy cover, −6'],
		[-8, 'Near total, −8']
	];
	const RANGE_NAMES = ['Short', 'Medium, −2', 'Long, −4', 'Extreme, −8'];
	const TRAITS: [string, string][] = $derived(
		[
			...['agility', 'smarts', 'spirit', 'strength', 'vigor'],
			...new Set([...Object.keys(SKILLS), ...Object.keys(x.skills)])
		].map((t) => [t, traitNameOf(x, t)])
	);
	const known = (t: string) => isAttribute(t) || t in x.skills;
</script>

{#snippet aimRow(a: Aim, i: number, ranged: boolean)}
	<div class="aim">
		<select
			aria-label="Target"
			value={targetOf(a)?.id}
			onchange={(e) => (a.id = e.currentTarget.value)}
		>
			{#each others as t (t.id)}
				<option value={t.id}>{t.name}{isOut(t.state, t.profile) ? ' (down)' : ''}</option>
			{/each}
		</select>
		{#if rows.length > 1 && !options.sweep}
			<label class="tick">
				dice
				<input type="number" class="num" min="1" max="8" bind:value={a.dice} />
			</label>
		{/if}
		{#if ranged}
			{#if tab === 'attack'}
				<select aria-label="Range" bind:value={a.range}>
					{#each RANGES as r, k (r)}<option value={r}>{RANGE_NAMES[k]}</option>{/each}
				</select>
			{/if}
			<select aria-label="Cover" bind:value={a.cover}>
				{#each COVER as [n, name] (n)}<option value={n}>{name}</option>{/each}
			</select>
		{/if}
		<select aria-label="Called Shot" bind:value={a.called}>
			<option value="">No Called Shot</option>
			{#each CALLED.filter((k) => k !== 'weapon') as k (k)}
				<option value={k}>At the {k}</option>
			{/each}
			{#if inHand(targetOf(a)).length}<option value="weapon">At its weapon</option>{/if}
		</select>
		{#if a.called === 'weapon' && itemOf(a)}
			<select
				aria-label="Which weapon"
				value={itemOf(a)}
				onchange={(e) => (a.item = e.currentTarget.value)}
			>
				{#each inHand(targetOf(a)) as w (w.key)}<option value={w.gear}>{w.name}</option>{/each}
			</select>
		{/if}
		<label class="tick"><input type="checkbox" bind:checked={a.drop} /> The Drop</label>
		{#if !ranged}
			<label class="tick"><input type="checkbox" bind:checked={a.unarmed} /> Unarmed</label>
		{/if}
		{#if i > 0}
			<button type="button" class="link" onclick={() => aims.splice(i, 1)}>Remove</button>
		{/if}
	</div>
{/snippet}

{#snippet warning(text: string)}
	{#if text}<p class="warn" role="status">{text}</p>{/if}
{/snippet}

{#snippet common()}
	<label class="field">
		Actions this turn
		<select value={actions} onchange={(e) => (chosen = Number(e.currentTarget.value))}>
			<option value={1}>One</option>
			<option value={2}>Two, −2</option>
			<option value={3}>Three, −4</option>
			{#if actions > 3}<option value={4}>Four, −6</option>{/if}
		</select>
	</label>
	<label class="field">
		Light
		<select bind:value={light}>
			<option value={null}>As the fight: {lightName(f.light)}</option>
			{#each LIGHTS.filter((l) => l.value !== f.light) as l (l.value)}
				<option value={l.value}>{l.name}{l.value ? `, ${signed(l.value)}` : ''}, this once</option>
			{/each}
		</select>
	</label>
{/snippet}

{#snippet dieBoxes(names: { name: string; dice: string[]; wild: boolean }[])}
	<label class="tick"><input type="checkbox" bind:checked={byHand} /> Type the dice</label>
	{#if byHand}
		{#each names as n, i (i)}
			<Dice
				label={n.name}
				dice={n.dice}
				wild={n.wild}
				bind:typed={() => typed[i] ?? {}, (v) => (typed[i] = v)}
			/>
		{/each}
	{/if}
{/snippet}

<div class="act">
	{#if quick.length || (helpless.length && !c.state.incapacitated)}
		<div class="buttons">
			{#each quick as q (q.text)}
				<button type="button" class="secondary" disabled={busy} onclick={() => ask(q.what)}>
					{q.text}
				</button>
			{/each}
			{#if !c.state.incapacitated && !c.state.dead}
				{#each helpless.slice(0, 4) as t (t.id)}
					<button type="button" class="secondary" onclick={() => finishing(t)}>
						Finishing Move on {t.name}…
					</button>
				{/each}
			{/if}
		</div>
	{/if}

	{#if dark}<p class="muted">{dark}</p>{/if}

	<div class="tabs">
		{#each [['attack', 'Attack'], ...(magic ? [['power', 'Power']] : []), ['roll', 'Other roll']] as [k, name] (k)}
			<button
				type="button"
				aria-pressed={tab === k}
				onclick={() => {
					tab = k as Tab;
					clear();
					if (tab === 'power' && !powerId) choosePower(magic?.powers[0]?.id ?? '');
				}}
			>
				{name}
			</button>
		{/each}
		{#each [['defend', 'Defend'], ['aim', 'Aim']] as const as [k, name] (k)}
			<label class="tick">
				<input
					type="checkbox"
					checked={c.posture.includes(k)}
					disabled={busy}
					onchange={() => ask({ type: 'posture', id: c.id, posture: k })}
				/>
				{name}
			</label>
		{/each}
	</div>

	{#if c.boosts.length || Object.keys(c.used).length}
		<p class="muted">
			{[
				...c.boosts.map((b) => `${signed(b.value)} ${b.reason}`),
				...Object.keys(c.used).map(
					(k) => `${x.traits.find((t) => t.id === k)?.name ?? k} used this round`
				)
			].join('; ')}
		</p>
	{/if}

	{#if tab === 'attack'}
		<div class="fields">
			<label class="field wide">
				With
				<select value={arm.key} onchange={(e) => ((armKey = e.currentTarget.value), clear())}>
					{#each x.arms as a (a.key)}
						<option value={a.key}>
							{a.name}{a.notes ? ` (${a.notes})` : ''}: {formatTrait(a.die)}, damage {a.damage}{a.ap
								? `, AP ${a.ap}`
								: ''}
						</option>
					{/each}
				</select>
			</label>
			{#if arm.rof > 1 && !options.burst}
				<label class="field">
					Rate of Fire
					<select bind:value={rof}>
						{#each Array.from({ length: arm.rof }, (o, i) => i + 1) as n (n)}<option value={n}>
								{n}
							</option>{/each}
					</select>
				</label>
			{/if}
			{#if machine}
				<label class="field">
					Fired from
					{#if arm.mountOnly}
						<select disabled><option>Its mount</option></select>
					{:else}
						<select
							value={ticks.bipod ? 'mount' : 'hands'}
							onchange={(e) => (ticks.bipod = e.currentTarget.value === 'mount')}
						>
							<option value="hands">The hands</option>
							<option value="mount">Bipod, tripod</option>
						</select>
					{/if}
				</label>
			{/if}
			{@render common()}
			{#if inMelee(arm, options)}
				<label class="field">
					Gang Up
					<select bind:value={gang}>
						{#each [0, 1, 2, 3, 4] as i (i)}
							<option value={i}>{i ? `${i} more on it, +${i}` : 'Alone'}</option>
						{/each}
					</select>
				</label>
			{/if}
		</div>
		{#each rows as a, i (i)}{@render aimRow(a, i, !melee)}{/each}
		{#if !template && (options.sweep || dice > rows.length)}
			<button type="button" class="link" onclick={() => aims.push(aimAt(foe?.id))}>
				Another target
			</button>
		{/if}
		<div class="ticks">
			{#each offers as [k, name] (k)}
				<label class="tick">
					<input type="checkbox" bind:checked={() => ticked(k), (v) => (ticks[k] = v)} />
					{name}
				</label>
			{/each}
			{#if band.length > 1 && !template}
				<label class="tick">
					<input type="checkbox" bind:checked={together} /> All {band.length} attack
				</label>
			{/if}
		</div>
		<details>
			<summary>
				More <span class="muted">
					{more
						.filter(([k]) => ticked(k))
						.map(([, name]) => name)
						.join(', ')}
				</span>
			</summary>
			<div class="ticks">
				{#each more as [k, name] (k)}
					<label class="tick">
						<input type="checkbox" bind:checked={() => ticked(k), (v) => (ticks[k] = v)} />
						{name}
					</label>
				{/each}
			</div>
			<div class="fields">
				<label class="field">
					Penalty for its speed
					<input type="number" min="0" max="10" bind:value={speed} />
				</label>
				<label class="field">
					Out of turn
					<select bind:value={free}>
						<option value="no">No</option>
						{#if has('first-strike', 'improved-first-strike')}
							<option value="first-strike">First Strike</option>
						{/if}
						{#if has('counterattack', 'improved-counterattack')}
							<option value="counterattack">Counterattack</option>
						{/if}
						<option value="other">Another free attack</option>
					</select>
				</label>
			</div>
		</details>
		{#key round}<Mods mods={[...own, ...lines.flatMap((l) => l.mods)]} bind:flip bind:extra />{/key}
		<Reminders
			{f}
			who={[
				{ c, at: ['attack', 'turn'] },
				...lines.map((l) => ({ c: l.y, at: ['attacked' as const] }))
			]}
		/>
		{@render dieBoxes(
			by.map((m) => ({
				name: `${m.name}, ${x.skills[arm.skill]?.name ?? traitNameOf(x, arm.skill)}`,
				dice: Array.from({ length: dice }, () => formatTrait(arm.die)),
				wild: m.profile.wildCard
			}))
		)}
		<p class="sum">
			{#each lines as l, i (i)}
				<span>
					{template ? 'To place it' : l.y.name}: <strong>{signed(l.total)}</strong> against
					<strong>{l.tn}</strong>
				</span>
			{/each}
			{#if gun}
				<span class="muted">
					Takes {spent} of {loadedIn(c.state, gun).loaded} loaded{by.length > 1 ? ', each' : ''}.
					{#if magsFor(c.state, gun).length}Also {magsText(magsFor(c.state, gun))}.{/if}
				</span>
			{/if}
			{#if isShot(arm, options)}<span class="muted">+2 for shot is counted.</span>{/if}
		</p>
		{#if stops}<p class="error">{stops}</p>{/if}
		{@render warning(tooMany(by, attackCost(x, options)))}
		<button type="button" disabled={busy || Boolean(stops) || !at.length} onclick={roll}>
			Roll the attack
		</button>
	{:else if tab === 'power' && magic && power}
		<div class="fields">
			<label class="field wide">
				Power
				<select value={power.id} onchange={(e) => choosePower(e.currentTarget.value)}>
					{#each magic.powers as p (p.id)}
						<option value={p.id}>{p.name} ({p.pp} PP, {p.range}, {p.duration})</option>
					{/each}
				</select>
			</label>
			<label class="field">
				Power Points
				<input type="number" min="0" max="60" bind:value={cost} />
			</label>
			<label class="field">
				Where
				<select bind:value={place}>
					{#each magic.places as p, i (i)}
						<option value={i}>{p.place}{p.modifier ? `, ${signed(p.modifier)}` : ''}</option>
					{/each}
				</select>
			</label>
			{@render common()}
			<label class="field">
				Damage, if it does any
				<input bind:value={harm} maxlength="40" placeholder="2d6" />
			</label>
			{#if harm}
				<label class="field">AP <input type="number" min="0" max="20" bind:value={ap} /></label>
			{/if}
		</div>
		{#if power.summary}<p class="muted">{power.summary}</p>{/if}
		{#if magic.military}
			<label class="tick">
				<input type="checkbox" bind:checked={military} /> A military system close by
			</label>
		{/if}
		{#if harm}
			{#each readDamage(harm).template ? aims.slice(0, 1) : aims as a, i (i)}
				{@render aimRow(a, i, true)}
			{/each}
			{#if !readDamage(harm).template}
				<button type="button" class="link" onclick={() => aims.push(aimAt(foe?.id))}>
					Another target
				</button>
			{/if}
		{:else}
			<fieldset class="who">
				<legend>On whom</legend>
				{#each f.combatants.filter((o) => !o.state.dead) as o (o.id)}
					<label class="tick">
						<input type="checkbox" bind:group={on} value={o.id} />
						{o.name}
					</label>
				{/each}
			</fieldset>
			<div class="fields">
				<label class="field">
					Resisted by
					<select bind:value={resist}>
						<option value="">Nothing</option>
						{#each ['agility', 'smarts', 'spirit', 'strength', 'vigor'] as t (t)}
							<option value={t}>{traitNameOf(x, t)}</option>
						{/each}
					</select>
				</label>
				{#if resist}
					<label class="field">
						Rolled
						<select bind:value={save}>
							<option value={false}>against the caster</option>
							<option value={true}>against 4, −2 on a raise</option>
						</select>
					</label>
				{/if}
				{#if !rule?.effect}
					<label class="field">
						Noted as
						<input bind:value={condition} maxlength="120" placeholder={power.name} />
					</label>
					<label class="field">
						For how many turns
						<input type="number" min="1" max="999" bind:value={turns} />
					</label>
				{/if}
			</div>
		{/if}
		{#key round}<Mods mods={castList} bind:flip bind:extra />{/key}
		<Reminders
			{f}
			who={[
				{ c, at: ['cast', 'turn'] },
				...castAsk.at.flatMap((t) => {
					const y = f.combatants.find((o) => o.id === t.id);
					return y ? [{ c: y, at: ['attacked' as const] }] : [];
				})
			]}
		/>
		{@render dieBoxes([
			{
				name: traitNameOf(x, magic.skill),
				dice: [formatTrait(magic.die)],
				wild: c.profile.wildCard
			}
		])}
		<p class="sum">
			<span>
				{traitNameOf(x, magic.skill)}
				<strong>{signed(plusses(activeMods(castList, flip, extra)))}</strong> against
				<strong>4</strong>
			</span>
			<span class="muted">{c.state.powerPoints} Power Points left.</span>
			{#if short}
				<span class="error">
					{short} short: −{short}, and a failure is a Critical Failure (SWADE p. 150).
				</span>
			{/if}
		</p>
		{@render warning(tooMany([c], 1))}
		<button type="button" disabled={busy || (Boolean(harm) && !struck.length)} onclick={castIt}>
			Cast {power.name}
		</button>
	{:else}
		<div class="fields">
			<label class="field">
				What for
				<select bind:value={as} onchange={() => ((act = null), clear())}>
					{#each ROLLS as [k, name] (k)}<option value={k}>{name}</option>{/each}
					<option value="finish">Finishing Move (no roll)</option>
				</select>
			</label>
			{#if open}
				<label class="field">
					With
					<select bind:value={trait}>
						{#each TRAITS as [k, name] (k)}
							<option value={k}>{name}{known(k) ? '' : ' (unskilled)'}</option>
						{/each}
					</select>
				</label>
			{/if}
			{#if NEEDS_FOE.includes(as)}
				<label class="field">
					{as === 'heal' ? 'On' : as === 'fear' ? 'Of' : as === 'free' ? 'Held by' : 'Against'}
					<select value={patient?.id ?? ''} onchange={(e) => (to = e.currentTarget.value)}>
						{#if as === 'fear'}<option value="">nobody here</option>{/if}
						{#each others as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
					</select>
				</label>
			{/if}
			{#if as === 'test'}
				<label class="field">
					To leave it
					<select bind:value={effect}>
						<option value="distracted">Distracted</option>
						<option value="vulnerable">Vulnerable</option>
					</select>
				</label>
			{:else if as === 'support'}
				<label class="field">
					Helping
					<select bind:value={forId}>
						<option value="" disabled>Whom?</option>
						{#each others as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
					</select>
				</label>
				<label class="field">
					With its
					<select bind:value={forTrait}>
						<option value="">next roll</option>
						{#each TRAITS as [k, name] (k)}<option value={k}>{name}</option>{/each}
					</select>
				</label>
			{:else if as === 'fear'}
				<label class="field">
					Modifier
					<input
						type="number"
						min="-10"
						max="10"
						bind:value={fear}
						placeholder={patient ? "the creature's" : '0'}
					/>
				</label>
			{/if}
			{#if as === 'push'}
				{#each [[c, pushing, (v: string) => (pushing = v)], [patient, braced, (v: string) => (braced = v)]] as const as [side, value, set], i (i)}
					{#if side}
						<label class="field">
							{i ? 'Answered with' : 'With'}
							<select {value} onchange={(e) => set(e.currentTarget.value)}>
								<option value="">its better one</option>
								<option value="strength">Strength</option>
								<option value="athletics">Athletics</option>
							</select>
						</label>
					{/if}
				{/each}
			{/if}
			{#if as === 'finish'}
				<label class="field wide">
					With
					<select value={ender?.key} onchange={(e) => (endWith = e.currentTarget.value)}>
						{#each lethal as a (a.key)}
							<option value={a.key}>{a.name}{a.notes ? ` (${a.notes})` : ''}</option>
						{/each}
					</select>
				</label>
			{:else}
				{@render common()}
			{/if}
		</div>
		{#if as === 'push'}
			<label class="tick"><input type="checkbox" bind:checked={ran} /> Ran 2″ or more first</label>
		{/if}
		{#if as === 'heal'}
			<label class="tick"><input type="checkbox" bind:checked={bare} /> No first aid kit</label>
		{/if}
		{#if unread}<p class="error">Take {unread.name}'s sheet again first.</p>{/if}
		{#if as === 'finish'}
			<p class="muted">
				Automatic against the completely helpless, unless you decide otherwise, and usually up close
				(SWADE p. 101).
			</p>
			{#each blunt ? [blunt] : doubts as d (d)}<p class="error">{d}</p>{/each}
			{@render warning(tooMany([c], 1))}
			<button type="button" disabled={busy || !patient || !ender || Boolean(blunt)} onclick={kill}>
				Kill {patient?.name}
			</button>
		{:else}
			{#if many && f.combatants.length > 1}
				<details>
					<summary>Others who roll <span class="muted">{who.length || ''}</span></summary>
					<div class="ticks">
						{#each others as o (o.id)}
							<label class="tick">
								<input type="checkbox" bind:group={who} value={o.id} />
								{o.name}
							</label>
						{/each}
					</div>
				</details>
			{/if}
			{#if allExtras}
				<label class="tick">
					<input type="checkbox" bind:checked={group} /> One roll with a Wild Die for them all
				</label>
			{/if}
			{#key round}<Mods mods={checkList} bind:flip bind:extra />{/key}
			<Reminders
				{f}
				who={[
					{
						c,
						at: [
							'roll',
							...(as === 'fear' ? ['fear' as const] : []),
							...(as === 'test' ? ['test' as const] : []),
							...(as === 'heal' ? ['heal' as const] : [])
						]
					},
					...(as === 'test' && patient ? [{ c: patient, at: ['tested' as const] }] : [])
				]}
			/>
			{@render dieBoxes(
				(checkAsk.group ? rollers.slice(0, 1) : rollers).map((r) => {
					const y = f.fighters[fighterKey(r)];
					const die = !y
						? undefined
						: isAttribute(rolled)
							? y.attributes[rolled]
							: y.skills[rolled]?.die;
					return {
						name: `${r.name}, ${traitNameOf(x, rolled)}`,
						dice: [formatTrait(die ?? { die: 4 })],
						wild: r.profile.wildCard || checkAsk.group
					};
				})
			)}
			{#if byHand && answered && patient}
				<Dice
					label="{patient.name}, {traitNameOf(x, answered)}"
					dice={['Trait die']}
					wild={patient.profile.wildCard}
					bind:typed={() => typedAgainst[0] ?? {}, (v) => (typedAgainst[0] = v)}
				/>
			{/if}
			{#if counted}
				<label class="tick">
					<input
						type="checkbox"
						checked={checkCost(checkFull) > 0}
						onchange={(e) => (act = e.currentTarget.checked)}
					/> It takes an action
				</label>
			{/if}
			{@render warning(tooMany(rollers, checkCost(checkFull)))}
			<button
				type="button"
				disabled={busy || Boolean(unread) || (as === 'support' && !forId)}
				onclick={rollCheck}
				aria-describedby="{id}-sum"
			>
				Roll {traitNameOf(x, rolled)}
			</button>
			<span id="{id}-sum" class="muted">
				{signed(
					plusses(
						activeMods(
							checkList.filter((m) => !m.key.startsWith('foe:')),
							flip,
							extra
						)
					)
				)}
				{answered && patient
					? `against ${patient.name}'s ${traitNameOf(x, answered)}`
					: 'against 4'}
			</span>
		{/if}
	{/if}
</div>

<style>
	.act > :global(* + *) {
		margin-top: 0.6rem;
	}
	.act {
		margin-bottom: 1rem;
		padding: 0.75rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		background: #fffdf8;
	}
	.tabs,
	.buttons,
	.ticks,
	.aim,
	.sum {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.75rem;
		align-items: center;
	}
	.tabs button {
		padding: 0.35rem 0.8rem;
		background: transparent;
		color: var(--ink);
		border: 1px solid var(--rule);
	}
	.tabs button[aria-pressed='true'] {
		background: var(--ink);
		border-color: var(--ink);
		color: #fff;
	}
	.buttons button {
		padding: 0.35rem 0.7rem;
	}
	.fields {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
		gap: 0.5rem 0.75rem;
	}
	.field {
		margin: 0;
	}
	.field.wide {
		grid-column: 1 / -1;
	}
	.field input,
	.field select {
		margin-top: 0.15rem;
		font-weight: 400;
	}
	.aim select {
		flex: 1 1 8rem;
		width: auto;
		min-width: 0;
	}
	.tick {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
		margin: 0;
		font-weight: 400;
	}
	.tick input[type='checkbox'] {
		width: auto;
	}
	.num {
		width: 4rem;
	}
	.warn {
		color: var(--accent);
		font-weight: 600;
	}
	.sum {
		margin-bottom: 0;
	}
	.who {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.75rem;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
	}
	summary {
		cursor: pointer;
	}
	details .ticks,
	details .fields {
		margin-top: 0.5rem;
	}
	p {
		margin-bottom: 0;
	}
</style>
