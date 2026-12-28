<script lang="ts">
	import {
		batteryOf,
		suggestedGallonsPerDay,
		vehicleWorksheet,
		type VehicleDoc
	} from '@sw-char/engine';
	import { untrack } from 'svelte';
	import type { VehicleSession } from './session.svelte.ts';
	import { amount } from './words.ts';
	import Worksheet from './Worksheet.svelte';

	let { s }: { s: VehicleSession } = $props();
	const p = $derived(s.doc.power);
	const w = $derived(vehicleWorksheet(s.snap, s.ev));
	const onLand = $derived(
		!s.ev.derived.aircraft && !s.doc.locomotion.every((id) => id.startsWith('water-'))
	);
	const gallonsADay = $derived(
		onLand && s.doc.weights.some((x) => x.lb)
			? Math.max(1, Math.round(suggestedGallonsPerDay(s.ev.weight.total)))
			: 0
	);

	type Power = NonNullable<VehicleDoc['power']>;
	/** Each method has fields of its own, so a change of method starts a new record. */
	function setMethod(by: string) {
		const gallons = p?.gallons ?? 0;
		if (by === 'day')
			s.doc.power = { by, gallons, gallonsPerDay: 0, roadMiles: 0, countryMiles: 0 };
		else if (by === 'energy') s.doc.power = { by, gallons, cruiseKw: 0 };
		else delete s.doc.power;
	}
	type ByEnergy = Extract<Power, { by: 'energy' }>;
	let unit = $state<'lb' | 'kwh'>(
		untrack(() => (p?.by === 'energy' && p.battery && 'kwh' in p.battery ? 'kwh' : 'lb'))
	);
	const held = (e: ByEnergy) => {
		if (!e.battery) return 0;
		return 'lb' in e.battery ? e.battery.lb : e.battery.kwh;
	};
	function setBattery(e: ByEnergy, n: number) {
		if (!n) delete e.battery;
		else e.battery = unit === 'lb' ? { lb: n } : { kwh: n };
	}
	const battery = $derived.by(() => {
		if (p?.by !== 'energy' || !p.battery) return '';
		const b = batteryOf(p.battery);
		const n = (x: number) => Math.round(x).toLocaleString('en-US');
		return unit === 'lb'
			? `That battery holds ${n(b.kwh)} kWh.`
			: `That battery weighs ${n(b.lb)} lb.`;
	});
	/** The same battery by its other figure. */
	function setUnit(e: ByEnergy, to: 'lb' | 'kwh') {
		unit = to;
		if (e.battery) setBattery(e, Math.round(batteryOf(e.battery)[to] * 100) / 100);
	}
</script>

{#snippet number(label: string, value: number, max: number, set: (n: number) => void, hint = '')}
	<label>
		{label}
		<input
			class="num"
			type="number"
			min="0"
			{max}
			step="any"
			placeholder={hint}
			value={value || ''}
			onchange={(e) => set(amount(e, max))}
		/>
	</label>
{/snippet}

<h2>Weight and range</h2>
<p class="muted">
	This step is optional. Over the Vehicle Guide's weight for its Size, a design gets a warning and
	nothing more. If the design is shared, other players do not see any of this.
</p>

<h3>Weights</h3>
<p class="muted">
	Everything aboard: the vehicle itself, weapons, equipment, people and cargo. Leave out fuel and
	batteries, whose weight is worked out from what you enter below.
</p>
{#each s.doc.weights as x, i (i)}
	<div class="add item">
		<input class="grow" bind:value={x.item} maxlength="120" aria-label="Item" />
		<input
			class="num"
			type="number"
			min="0"
			max="10000000"
			step="any"
			aria-label="Pounds for {x.item || 'it'}"
			value={x.lb || ''}
			onchange={(e) => (x.lb = amount(e, 10_000_000))}
		/>
		<span class="muted">lb</span>
		<button class="link" type="button" onclick={() => s.doc.weights.splice(i, 1)}>Remove</button>
	</div>
{/each}
{#if s.doc.weights.length < 60}
	<button class="secondary" type="button" onclick={() => s.doc.weights.push({ item: '', lb: 0 })}>
		Add an item
	</button>
{/if}

<h3>Fuel and range</h3>
<label for="v-method">Work out the range</label>
<select id="v-method" value={p?.by ?? ''} onchange={(e) => setMethod(e.currentTarget.value)}>
	<option value="">Not worked out</option>
	<option value="day">By the day: fuel used in a day's travel</option>
	<option value="energy">By energy: electric drive, from fuel, batteries or both</option>
</select>
{#if p?.by === 'day'}
	<div class="fields">
		{@render number('Fuel, gallons', p.gallons, 1_000_000, (n) => (p.gallons = n))}
		{@render number('Gallons a day', p.gallonsPerDay, 100_000, (n) => (p.gallonsPerDay = n))}
		{@render number('Miles a day on roads', p.roadMiles, 5000, (n) => (p.roadMiles = n))}
		{@render number(
			'Miles a day across country',
			p.countryMiles,
			5000,
			(n) => (p.countryMiles = n)
		)}
	</div>
	{#if gallonsADay && gallonsADay !== p.gallonsPerDay}
		<p class="muted">
			In proportion to an ordinary Stryker's weight and fuel, it would use {gallonsADay} gallons a day.
			<button class="link" type="button" onclick={() => (p.gallonsPerDay = gallonsADay)}>
				Use {gallonsADay}
			</button>
		</p>
	{/if}
	{#if !p.gallonsPerDay}<p class="muted">Enter the gallons a day to see the range.</p>{/if}
{:else if p?.by === 'energy'}
	<div class="fields">
		{@render number('Fuel, gallons', p.gallons, 1_000_000, (n) => (p.gallons = n))}
		{@render number('Battery', held(p), 1_000_000, (n) => setBattery(p, n))}
		<label>
			Battery given in
			<select
				value={unit}
				onchange={(e) => setUnit(p, e.currentTarget.value === 'kwh' ? 'kwh' : 'lb')}
			>
				<option value="lb">pounds</option>
				<option value="kwh">kWh</option>
			</select>
		</label>
		{@render number('Power to cruise, kW', p.cruiseKw, 1_000_000, (n) => (p.cruiseKw = n))}
		{@render number(
			'Cruising speed, mph',
			p.mph ?? 0,
			5000,
			(n) => {
				if (n) p.mph = n;
				else delete p.mph;
			},
			String(s.ev.derived.mph)
		)}
	</div>
	<p class="muted">
		{battery}
		With no cruising speed entered, it cruises at its top speed.
		{#if !p.cruiseKw}Enter the power to cruise to see the range.{/if}
	</p>
{/if}

{#if w}
	<h3>What it comes to</h3>
	<Worksheet {w} />
	{#if s.ev.weight.limit === undefined}
		<p class="muted">
			The app has no weight limit for {onLand || s.ev.derived.aircraft
				? 'this Size'
				: 'watercraft'}, so it only adds up.
		</p>
	{/if}
{/if}

<style>
	h3 {
		margin: 1.25rem 0 0.4rem;
	}
	p.muted {
		font-size: 0.9rem;
		margin: 0.3rem 0 0.4rem;
	}
	.item {
		margin-bottom: 0.4rem;
	}
	.item .num {
		width: 7rem;
	}
	.fields {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem 1.25rem;
		align-items: end;
		margin-top: 0.75rem;
	}
	.fields label {
		margin: 0;
	}
	.fields select {
		display: block;
		width: auto;
	}
</style>
