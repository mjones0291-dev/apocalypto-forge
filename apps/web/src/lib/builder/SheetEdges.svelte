<script lang="ts">
	import { choiceName, cite } from '#lib/format.ts';
	import EdgeFields from './EdgeFields.svelte';
	import EdgePicker from './EdgePicker.svelte';
	import HindrancePicker from './HindrancePicker.svelte';
	import type { SheetBuilder } from './sheet.svelte.ts';

	let { b }: { b: SheetBuilder } = $props();

	let picking = $state<'edge' | 'hindrance' | ''>('');
	const toggle = (what: 'edge' | 'hindrance') => (picking = picking === what ? '' : what);

	function addHindrance(id: string) {
		const both = b.rules.get('hindrance', id)?.severity === 'minor-or-major';
		b.build.hindrances.push({ id, ...(both ? { major: false } : {}) });
		picking = '';
	}
	function setText(i: number, text: string) {
		const h = b.build.hindrances[i]!;
		if (text) h.text = text;
		else delete h.text;
	}
</script>

<h2>Edges</h2>
{#each b.build.edges as e, i (i)}
	{const item = $derived(b.rules.get('edge', e.id))}
	<div class="taken">
		<div class="head">
			<strong>
				{b.rules.name('edge', e.id)}{e.choice ? ` (${choiceName(e.id, e.choice, b.rules)})` : ''}
			</strong>
			{#if item}<span class="muted">{cite(item.source)}</span>{/if}
			<button
				class="link"
				type="button"
				aria-label="Remove {b.rules.name('edge', e.id)}"
				onclick={() => b.build.edges.splice(i, 1)}
			>
				Remove
			</button>
		</div>
		<p class="muted">{item?.summary}</p>
		<EdgeFields
			entry={e}
			step={b.options.without(i)}
			rules={b.rules}
			loose
			onchange={(next) => (b.build.edges[i] = next)}
		/>
	</div>
{:else}
	<p class="muted">None.</p>
{/each}
<button
	class="secondary"
	type="button"
	aria-expanded={picking === 'edge'}
	onclick={() => toggle('edge')}
>
	{picking === 'edge' ? 'Close the list' : 'Add an Edge'}
</button>
{#if picking === 'edge'}
	<EdgePicker
		step={b.options}
		rules={b.rules}
		onpick={(id) => {
			b.build.edges.push({ id });
			picking = '';
		}}
	/>
{/if}

<h2 class="next">Hindrances</h2>
{#each b.build.hindrances as h, i (h.id)}
	{const item = $derived(b.rules.get('hindrance', h.id))}
	<div class="taken">
		<div class="head">
			<strong>{b.rules.name('hindrance', h.id)}</strong>
			{#if item?.severity === 'minor-or-major'}
				<select
					aria-label="Severity of {item.name}"
					value={h.major ? 'major' : 'minor'}
					onchange={(e) => (b.build.hindrances[i]!.major = e.currentTarget.value === 'major')}
				>
					<option value="minor">Minor</option>
					<option value="major">Major</option>
				</select>
			{:else}
				<span class="tag">{item?.severity === 'major' ? 'Major' : 'Minor'}</span>
			{/if}
			<button
				class="link"
				type="button"
				aria-label="Remove {b.rules.name('hindrance', h.id)}"
				onclick={() => b.build.hindrances.splice(i, 1)}
			>
				Remove
			</button>
		</div>
		<p class="muted">{item?.summary}</p>
		<input
			aria-label="Details of {b.rules.name('hindrance', h.id)}"
			placeholder="Details, such as who the Enemy is"
			maxlength="200"
			value={h.text ?? ''}
			oninput={(e) => setText(i, e.currentTarget.value)}
		/>
	</div>
{:else}
	<p class="muted">None.</p>
{/each}
<button
	class="secondary"
	type="button"
	aria-expanded={picking === 'hindrance'}
	onclick={() => toggle('hindrance')}
>
	{picking === 'hindrance' ? 'Close the list' : 'Add a Hindrance'}
</button>
{#if picking === 'hindrance'}
	<HindrancePicker rules={b.rules} have={b.build.hindrances} onpick={addHindrance} />
{/if}

<style>
	h2.next {
		margin-top: 1.5rem !important;
	}
</style>
