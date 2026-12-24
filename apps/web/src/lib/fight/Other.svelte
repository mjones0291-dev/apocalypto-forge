<script lang="ts">
	import {
		formatTrait,
		isAttribute,
		type PlayerRequest,
		type SeenCombatant,
		type SeenMine,
		type SeenTrait
	} from '@sw-char/engine';
	import Panel from './Panel.svelte';

	/** What a player does to somebody, or for them, that is neither an attack nor a power. */
	let {
		m,
		targets,
		ask,
		busy
	}: {
		m: SeenMine;
		/** Everyone else they can see, foes first. */
		targets: SeenCombatant[];
		ask: (what: PlayerRequest) => Promise<boolean>;
		busy: boolean;
	} = $props();

	const DEEDS = {
		test: 'A Test',
		support: 'Support',
		grapple: 'Grapple',
		push: 'Push',
		heal: 'Healing'
	};
	type Deed = keyof typeof DEEDS;
	let deed = $state<Deed>('test');
	const helps = $derived(deed === 'support' || deed === 'heal');
	/** Friends first when it is help, and themselves too for Healing. */
	const others = $derived(
		helps
			? [
					...targets.toReversed(),
					...(deed === 'heal' ? [{ id: m.id, name: `${m.name}, yourself`, down: false }] : [])
				]
			: targets
	);
	let to = $state('');
	const whom = $derived(others.find((t) => t.id === to) ?? others[0]);

	const skills = $derived(m.traits.filter((t) => !isAttribute(t.id)));
	let effect = $state<'distracted' | 'vulnerable'>('distracted');
	let helpOn = $state('shooting');
	let helpWith = $state('shooting');
	const worth = (t: SeenTrait) => t.die.die + 2 * (t.die.bonus ?? 0) - (t.untrained ? 4 : 0);
	const die = (id: string) => worth(m.traits.find((t) => t.id === id)!);
	/** Their best skill until they pick one; fists and guns are seldom what a Test is made with. */
	let testing = $state('');
	const testWith = $derived(
		testing ||
			skills
				.filter((t) => !['fighting', 'shooting'].includes(t.id))
				.toSorted((a, b) => worth(b) - worth(a))[0]!.id
	);
	let pushing = $state<'' | 'strength' | 'athletics'>('');
	const pushWith = $derived(
		pushing || (die('athletics') > die('strength') ? 'athletics' : 'strength')
	);
	let ran = $state(false);
	let bare = $state(false);

	async function roll() {
		if (!whom) return;
		const id = whom.id;
		const what: Record<Deed, PlayerRequest> = {
			test: { do: 'test', to: id, trait: testWith, effect },
			support: { do: 'support', to: id, trait: helpOn, with: helpWith },
			grapple: { do: 'grapple', to: id },
			push: { do: 'push', to: id, trait: pushWith, ran },
			heal: { do: 'heal', to: id, bare }
		};
		if (await ask(what[deed])) ran = false;
	}
	const SAYS: Record<Deed, string> = {
		test: 'They resist with what your skill is linked to. A raise leaves them Shaken too (SWADE p. 108).',
		support: '+1 on their next roll of it, or +2 with a raise (SWADE p. 106).',
		grapple: 'Athletics against theirs: Entangled, or Bound with a raise (SWADE p. 101).',
		push: 'Moves them back, and they may fall Prone (SWADE p. 104).',
		heal: 'In a fight it stops Bleeding Out. Wounds take 10 minutes each (SWADE p. 96).'
	};
</script>

{#snippet traits(list: SeenTrait[])}
	{#each list as t (t.id)}
		<option value={t.id}>{t.name}: {formatTrait(t.die)}{t.untrained ? ' −2' : ''}</option>
	{/each}
{/snippet}

<Panel label="Do something else with {m.name}">
	<label>
		What
		<select bind:value={deed}>
			{#each Object.entries(DEEDS) as [k, name] (k)}<option value={k}>{name}</option>{/each}
		</select>
	</label>
	<label>
		{helps ? 'Whom you help' : 'Whom'}
		<select value={whom?.id} onchange={(e) => (to = e.currentTarget.value)}>
			{#each others as t (t.id)}
				<option value={t.id}>{t.name}{t.down ? ' (down)' : ''}</option>
			{/each}
		</select>
	</label>
	{#if deed === 'test'}
		<label>
			With
			<select value={testWith} onchange={(e) => (testing = e.currentTarget.value)}>
				{@render traits(skills)}
			</select>
		</label>
		<label>
			To leave them
			<select bind:value={effect}>
				<option value="distracted">Distracted</option>
				<option value="vulnerable">Vulnerable</option>
			</select>
		</label>
	{:else if deed === 'support'}
		<label>
			On their
			<select bind:value={helpOn}>
				{#each m.traits as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
			</select>
		</label>
		<label>With your <select bind:value={helpWith}>{@render traits(m.traits)}</select></label>
	{:else if deed === 'push'}
		<label>
			With
			<select
				value={pushWith}
				onchange={(e) => (pushing = e.currentTarget.value as 'strength' | 'athletics')}
			>
				{@render traits(m.traits.filter((t) => t.id === 'strength' || t.id === 'athletics'))}
			</select>
		</label>
		<label class="tick">
			<input type="checkbox" bind:checked={ran} /> After running at least 2″, +2
		</label>
	{:else if deed === 'heal'}
		<label class="tick">
			<input type="checkbox" bind:checked={bare} /> Without a first aid kit, −1
		</label>
	{/if}
	<button type="button" disabled={busy || !whom} onclick={roll}>
		Roll for {deed === 'test' ? 'a Test' : DEEDS[deed]}
	</button>
	<p class="muted">{SAYS[deed]}</p>
</Panel>
