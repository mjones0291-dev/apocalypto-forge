<script lang="ts">
	/** Monstrous abilities: the ruleset's, or the GM's own. */
	import type { AbilityEntry } from '@sw-char/engine';
	import { cite } from '#lib/format.ts';
	import OptionList, { type Choice } from './OptionList.svelte';
	import type { EditSession } from './session.svelte.ts';

	let { b }: { b: EditSession } = $props();

	const list = $derived(b.doc.abilities ?? []);
	function set(next: AbilityEntry[]) {
		if (next.length) b.doc.abilities = next;
		else delete b.doc.abilities;
	}
	const change = (i: number, a: AbilityEntry) => set(list.map((x, j) => (j === i ? a : x)));

	const choices = $derived(
		[...b.rules.all('ability')]
			.sort((x, y) => x.name.localeCompare(y.name))
			.map((a): Choice => ({
				key: a.id,
				name: a.name,
				status: 'ok',
				summary: a.summary,
				cite: cite(a.source)
			}))
	);
	let picking = $state(false);
	function add(id: string) {
		set([...list, { id }]);
		picking = false;
	}

	function setValue(i: number, text: string) {
		const a = list[i]!;
		if (!('id' in a)) return;
		const rest = { ...a };
		delete rest.value;
		const n = Math.trunc(Number(text));
		change(i, text === '' || Number.isNaN(n) ? rest : { ...rest, value: clamp(n) });
	}
	const clamp = (n: number) => Math.min(40, Math.max(-20, n));
	function setText(i: number, text: string) {
		const rest = { ...list[i]! };
		delete rest.text;
		change(i, text ? { ...rest, text } : rest);
	}

	let name = $state('');
	let words = $state('');
	function addOwn(e: SubmitEvent) {
		e.preventDefault();
		if (!name.trim()) return;
		set([...list, { name: name.trim(), ...(words.trim() ? { text: words.trim() } : {}) }]);
		name = words = '';
	}
</script>

{#each list as a, i (i)}
	{const item = $derived('id' in a ? b.rules.get('ability', a.id) : undefined)}
	{const title = $derived('id' in a ? b.rules.name('ability', a.id) : a.name)}
	<div class="taken">
		<div class="head">
			<strong>{title}</strong>
			{#if item?.takes === 'number' && 'id' in a}
				<input
					class="num"
					type="number"
					min="-20"
					max="40"
					aria-label="{title}: number"
					value={a.value ?? ''}
					onchange={(e) => setValue(i, e.currentTarget.value)}
				/>
			{/if}
			<span class="muted">{item ? cite(item.source) : 'Your own'}</span>
			{#if i > 0}
				<button
					class="link"
					type="button"
					aria-label="Move {title} earlier"
					onclick={() => set([...list.slice(0, i - 1), a, list[i - 1]!, ...list.slice(i + 1)])}
				>
					Move up
				</button>
			{/if}
			<button
				class="link"
				type="button"
				aria-label="Remove {title}"
				onclick={() => set(list.filter((_, j) => j !== i))}
			>
				Remove
			</button>
		</div>
		{#if item}<p class="muted">{item.summary}</p>{/if}
		{#if item?.takes !== 'number'}
			<input
				maxlength="400"
				aria-label="{title}: details"
				placeholder={item?.takes === 'text' ? 'What it names, such as Silver or Str+d6' : 'Details'}
				value={a.text ?? ''}
				oninput={(e) => setText(i, e.currentTarget.value)}
			/>
		{/if}
	</div>
{:else}
	<p class="muted">None.</p>
{/each}

<button
	class="secondary"
	type="button"
	aria-expanded={picking}
	onclick={() => (picking = !picking)}
>
	{picking ? 'Close the list' : 'Add from the books'}
</button>
{#if picking}<OptionList {choices} onpick={add} label="abilities" />{/if}

<h4>Add one of your own</h4>
<form class="add" onsubmit={addOwn}>
	<input aria-label="Name of the ability" placeholder="Name" maxlength="80" bind:value={name} />
	<input
		class="grow"
		aria-label="What the ability does"
		placeholder="What it does, in a line"
		maxlength="400"
		bind:value={words}
	/>
	<button class="secondary" type="submit" disabled={!name.trim()}>Add</button>
</form>

<style>
	h4 {
		margin: 1rem 0 0.4rem;
	}
</style>
