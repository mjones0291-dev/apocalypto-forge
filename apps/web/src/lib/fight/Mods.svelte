<script lang="ts">
	import { counts, signed, type Mod, type Plus } from '@sw-char/engine';

	/**
	 * What will be added to a roll, each with a tick the GM may change, and one more of the GM's
	 * own. `flip` has the keys of those switched from how the rules have them. Put it in a key block
	 * to start it afresh once the roll has been made.
	 */
	let {
		mods,
		flip = $bindable([]),
		extra = $bindable([])
	}: { mods: Mod[]; flip: string[]; extra: Plus[] } = $props();

	/** The same modifier against several targets is shown once. */
	const shown = $derived(
		mods.filter((m, i) => mods.findIndex((x) => x.key === m.key && x.value === m.value) === i)
	);
	const toggle = (key: string) =>
		(flip = flip.includes(key) ? flip.filter((k) => k !== key) : [...flip, key]);

	let value = $state<number | null>(null);
	let reason = $state('');
	const own = () => {
		extra = value ? [{ value, reason: reason.trim() || 'the GM' }] : [];
	};
</script>

<div class="mods">
	{#each shown as m, i (`${m.key}:${i}`)}
		<label class={{ off: !counts(mods, m, flip) }}>
			<input
				type="checkbox"
				checked={counts(mods, m, flip)}
				disabled={Boolean(m.needs) && !mods.some((x) => x.key === m.needs && counts(mods, x, flip))}
				onchange={() => toggle(m.key)}
			/>
			{m.value ? `${signed(m.value)} ` : ''}{m.reason}
		</label>
	{/each}
	<span class="own">
		<input
			type="number"
			min="-50"
			max="50"
			bind:value
			oninput={own}
			placeholder="±"
			aria-label="Another modifier"
		/>
		<input
			bind:value={reason}
			oninput={own}
			maxlength="120"
			placeholder="another reason"
			aria-label="Its reason"
		/>
	</span>
</div>

<style>
	.mods {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem 0.5rem;
		align-items: center;
	}
	label {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
		margin: 0;
		padding: 0.15rem 0.55rem;
		border: 1px solid var(--rule);
		border-radius: 1rem;
		background: #fff;
		font-weight: 400;
	}
	.off {
		color: var(--muted);
		text-decoration: line-through;
		background: transparent;
	}
	.own {
		display: inline-flex;
		gap: 0.25rem;
	}
	input {
		width: auto;
	}
	.own input {
		padding: 0.2rem 0.4rem;
		width: 9rem;
	}
	.own input[type='number'] {
		width: 4rem;
	}
</style>
