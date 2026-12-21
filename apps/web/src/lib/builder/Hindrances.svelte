<script lang="ts">
	import { cite } from '#lib/format.ts';
	import type { Builder } from './builder.svelte.ts';
	import OptionList, { type Choice } from './OptionList.svelte';

	let { b }: { b: Builder } = $props();

	const c = $derived(b.build.creation);
	const max = $derived(b.rules.setting('maxHindrancePoints', 4));
	const isMajor = (id: string, major?: boolean) =>
		major ?? b.rules.get('hindrance', id)?.severity === 'major';
	const given = $derived(c.hindrances.reduce((n, h) => n + (isMajor(h.id, h.major) ? 2 : 1), 0));
	const points = $derived(Math.min(given, max));
	const spent = $derived(
		2 * c.hindrancePoints.attributes + 2 * c.hindrancePoints.edges + c.hindrancePoints.skills
	);

	const choices = $derived(
		b.rules
			.all('hindrance')
			.filter((h) => !c.hindrances.some((x) => x.id === h.id))
			.sort((x, y) => x.name.localeCompare(y.name))
			.map((h): Choice => ({
				key: h.id,
				name: h.name,
				status: h.access === 'gm' ? 'gm' : 'ok',
				meta:
					h.severity === 'minor-or-major'
						? 'Minor or Major'
						: h.severity === 'major'
							? 'Major'
							: 'Minor',
				summary: h.summary,
				cite: cite(h.source)
			}))
	);
	function add(id: string) {
		const both = b.rules.get('hindrance', id)?.severity === 'minor-or-major';
		b.build.creation.hindrances.push({ id, ...(both ? { major: false } : {}) });
	}
	const drop = (i: number) => b.build.creation.hindrances.splice(i, 1);
	function setText(i: number, text: string) {
		const h = b.build.creation.hindrances[i]!;
		if (text) h.text = text;
		else delete h.text;
	}

	const SPENDS = [
		{ key: 'attributes', name: 'Attribute points', cost: 2 },
		{ key: 'edges', name: 'Extra Edges', cost: 2 },
		{ key: 'skills', name: 'Skill points', cost: 1 }
	] as const;
</script>

<h2>Hindrances</h2>
<p>
	Major is worth 2 points and Minor 1, up to {max} points. More Hindrances than that are allowed and earn
	nothing further.
</p>

{#each c.hindrances as h, i (h.id)}
	{const item = $derived(b.rules.get('hindrance', h.id))}
	<div class="taken">
		<div class="head">
			<strong>{b.rules.name('hindrance', h.id)}</strong>
			{#if item?.severity === 'minor-or-major'}
				<select
					aria-label="Severity of {item.name}"
					value={h.major ? 'major' : 'minor'}
					disabled={b.creationLocked}
					onchange={(e) =>
						(b.build.creation.hindrances[i]!.major = e.currentTarget.value === 'major')}
				>
					<option value="minor">Minor (1)</option>
					<option value="major">Major (2)</option>
				</select>
			{:else}
				<span class="tag">{item?.severity === 'major' ? 'Major (2)' : 'Minor (1)'}</span>
			{/if}
			{#if !b.creationLocked}
				<button class="link" type="button" onclick={() => drop(i)}>Remove</button>
			{/if}
		</div>
		<p class="muted">{item?.summary}</p>
		<input
			aria-label="Details of {b.rules.name('hindrance', h.id)}"
			placeholder="Details, such as who the Enemy is"
			maxlength="200"
			disabled={b.buildLocked}
			value={h.text ?? ''}
			oninput={(e) => setText(i, e.currentTarget.value)}
		/>
	</div>
{/each}

<h3>Spend the points</h3>
<p><strong class={{ over: spent > points }}>{spent} of {points} points spent.</strong></p>
<div class="spends">
	{#each SPENDS as s (s.key)}
		<div>
			<span>{s.name} <span class="muted">({s.cost} each)</span></span>
			<span class="count">
				<button
					class="step"
					type="button"
					aria-label="Fewer: {s.name}"
					disabled={b.creationLocked || c.hindrancePoints[s.key] === 0}
					onclick={() => b.build.creation.hindrancePoints[s.key]--}
				>
					−
				</button>
				{c.hindrancePoints[s.key]}
				<button
					class="step"
					type="button"
					aria-label="More: {s.name}"
					disabled={b.creationLocked || spent + s.cost > points}
					onclick={() => b.build.creation.hindrancePoints[s.key]++}
				>
					+
				</button>
			</span>
		</div>
	{/each}
</div>

{#if !b.creationLocked}
	<h3>Add a Hindrance</h3>
	<OptionList {choices} onpick={add} label="Hindrances" />
{/if}

<style>
	.over {
		color: var(--accent);
	}
	.taken {
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		background: #fff;
		padding: 0.6rem 0.8rem;
		margin-bottom: 0.5rem;
	}
	.taken p {
		margin: 0.25rem 0 0.4rem;
		font-size: 0.9rem;
	}
	.head {
		display: flex;
		gap: 0.75rem;
		align-items: center;
	}
	.head select {
		width: auto;
		padding: 0.2rem 0.4rem;
	}
	.head button {
		margin-left: auto;
	}
	.spends {
		display: grid;
		gap: 0.4rem;
		max-width: 420px;
	}
	.spends > div {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.count {
		white-space: nowrap;
	}
</style>
