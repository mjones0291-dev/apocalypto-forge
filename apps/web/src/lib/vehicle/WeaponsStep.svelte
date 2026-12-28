<script lang="ts">
	import OptionList from '#lib/builder/OptionList.svelte';
	import { weaponChoices } from './choices.ts';
	import type { VehicleSession } from './session.svelte.ts';
	import { MOUNT_NAMES, whole } from './words.ts';

	let { s }: { s: VehicleSession } = $props();
	const choices = $derived(weaponChoices(s.snap, s.rules));
	const mounts = Object.entries(MOUNT_NAMES);
</script>

<h2>Weapons</h2>
{#each s.doc.weapons as w, i (i)}
	{@const item = s.rules.get('vehicle-weapon', w.id)}
	<div class="taken">
		<div class="head">
			<strong>{item?.name ?? w.id}</strong>
			{#if item?.access === 'gm'}<span class="tag gm">Ask the GM</span>{/if}
			<button
				class="link"
				type="button"
				aria-label="Remove {item?.name}"
				onclick={() => s.doc.weapons.splice(i, 1)}
			>
				Remove
			</button>
		</div>
		<div class="fields">
			<label>
				Mount
				<select bind:value={w.mount}>
					{#each mounts as [id, name] (id)}<option value={id}>{name}</option>{/each}
				</select>
			</label>
			<label>
				Linked
				<select bind:value={w.linked}>
					{#each [1, 2, 3, 4] as n (n)}
						<option value={n}>{n === 1 ? 'Single' : `${n} as one`}</option>
					{/each}
				</select>
			</label>
			<label>
				Extra loads
				<input
					class="num"
					type="number"
					min="0"
					max="50"
					value={w.reloads}
					onchange={(e) => (w.reloads = whole(e, 0, 50))}
				/>
			</label>
			<label class="grow">
				Where
				<input
					maxlength="80"
					placeholder="roof, left door"
					value={w.place ?? ''}
					oninput={(e) => {
						if (e.currentTarget.value.trim()) w.place = e.currentTarget.value;
						else delete w.place;
					}}
				/>
			</label>
		</div>
	</div>
{:else}
	<p class="muted">None. A weapon that only some journeys need can be a load instead.</p>
{/each}

<h3>Add a weapon</h3>
<OptionList
	{choices}
	label="weapons"
	onpick={(id) => s.doc.weapons.push({ id, linked: 1, mount: 'turret', reloads: 0 })}
/>

<style>
	.fields {
		display: flex;
		flex-wrap: wrap;
		gap: 0 0.75rem;
	}
	.fields label {
		margin: 0.4rem 0 0;
		max-width: 100%;
	}
	.grow {
		flex: 1 1 160px;
	}
</style>
