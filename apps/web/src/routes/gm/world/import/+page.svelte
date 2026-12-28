<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();

	type Plan = NonNullable<Extract<PageProps['form'], { plan: unknown }>>['plan'];
	type Item = Plan['items'][number];
	/** Kept apart from `form`, which a refusal replaces. */
	let looked = $state<{ json: string; plan: Plan }>();
	let ticked = $state<string[]>([]);
	$effect(() => {
		if (form && 'plan' in form && form.plan) {
			looked = { json: form.json, plan: form.plan };
			ticked = form.plan.items.filter((i) => i.take).map((i) => i.key);
		} else if (form && 'done' in form) looked = undefined;
	});

	const SECTIONS: { standing: Item['standing']; title: string; about: string }[] = [
		{
			standing: 'edited',
			title: 'Changed here',
			about: 'You have worked on these in the app. A tick replaces the parts named with the file’s.'
		},
		{
			standing: 'changed',
			title: 'Newer in the file',
			about: 'Untouched here since they last came in.'
		},
		{ standing: 'new', title: 'New', about: 'These come in for you alone.' },
		{ standing: 'removed', title: 'Removed here', about: 'A tick brings one back, for you alone.' }
	];
	const same = $derived(looked?.plan.items.filter((i) => i.standing === 'same').length ?? 0);
	const open = $derived(looked?.plan.items.filter((i) => i.standing !== 'same') ?? []);
</script>

<svelte:head><title>Bring in places · Character Forge</title></svelte:head>

<p><a href={resolve('/world')}>The world</a></p>
<h1>Bring in places and organizations</h1>
<p class="muted">
	From a world file kept outside the app. You see what it would do first. Nothing that comes in is
	shown to players until you share it.
</p>

{#if form && 'message' in form}<p class="error" role="alert">{form.message}</p>{/if}
{#if form && 'done' in form}
	<p class="card" role="status">
		{form.done === 1 ? 'One entry' : `${form.done} entries`} brought in.
		<a href={resolve('/world')}>See the world</a>
	</p>
{/if}

<form method="POST" action="?/look" enctype="multipart/form-data" use:enhance class="card">
	<label for="file">World file (.json)</label>
	<input id="file" type="file" name="file" accept=".json,application/json" required />
	<button class="secondary" type="submit">Look at it</button>
</form>

{#if looked}
	<form method="POST" action="?/take" use:enhance class="card">
		<input type="hidden" name="json" value={looked.json} />
		{#if looked.plan.source}<p class="muted">{looked.plan.source}</p>{/if}
		{#each SECTIONS as s (s.standing)}
			{@const items = open.filter((i) => i.standing === s.standing)}
			{#if items.length}
				<h2>{s.title} ({items.length})</h2>
				<p class="muted">{s.about}</p>
				{#each items as i (i.key)}
					<label class="tick">
						<input type="checkbox" name="key" value={i.key} bind:group={ticked} />
						<span>
							{i.name}
							<span class="muted">
								{i.kind}{i.parts.length ? `; differs in ${i.parts.join(', ')}` : ''}
							</span>
							{#if i.namesake}<span class="tag gm">You have one of this name already</span>{/if}
							{#if i.shared}<span class="tag bad">Players see it: new words show at once</span>{/if}
						</span>
					</label>
				{/each}
			{/if}
		{/each}
		{#if same}
			<p class="muted">
				{same === 1 ? 'One entry is' : `${same} entries are`} the same here already.
			</p>
		{/if}
		{#if open.length}
			<button type="submit" disabled={!ticked.length}>Bring in the ticked ({ticked.length})</button>
		{/if}
	</form>
{/if}

<style>
	form {
		margin-bottom: 1rem;
	}
	h2 {
		margin: 1rem 0 0;
	}
	.tick {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		margin: 0.25rem 0;
		font-weight: normal;
	}
</style>
