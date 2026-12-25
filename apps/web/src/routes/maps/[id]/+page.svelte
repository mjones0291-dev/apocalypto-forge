<script lang="ts">
	import {
		FightError,
		MAX_SIDE,
		paintMap,
		picturesSecret,
		resizeMap,
		type FightMap,
		type Paint,
		type Picture,
		type Run
	} from '@sw-char/engine';
	import { untrack } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Board from '#lib/map/Board.svelte';
	import PaintTools from '#lib/map/PaintTools.svelte';
	import PictureForm from '#lib/map/PictureForm.svelte';
	import { PICTURE_TELLS, type Tool } from '#lib/map/draw.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let map = $state.raw(untrack(() => data.saved.map));
	let revision = untrack(() => data.saved.revision);
	let id = untrack(() => data.saved.id);
	/** What it was before each change, to go back to. */
	let past = $state.raw<FightMap[]>([]);
	$effect.pre(() => {
		// Another map, as after copying one.
		if (data.saved.id === id) return;
		({ id, revision, map } = data.saved);
		past = [];
	});

	let tool = $state<Tool>();
	let paint = $state<Paint>();
	let painting = $state(true);
	let problem = $state('');

	// ---- saving: every change, one after another ---------------------------------------------

	let saving = $state(false);
	let unsaved = $state(false);
	/** It cannot be saved any more: somebody has been here since. */
	let stuck = $state(false);
	async function save() {
		if (saving || stuck) return;
		saving = true;
		try {
			while (unsaved) {
				unsaved = false;
				const res = await fetch(resolve('/maps/[id]', { id }), {
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ base: revision, map }),
					signal: AbortSignal.timeout(15_000)
				});
				const body = (await res.json().catch(() => null)) as {
					revision?: number;
					message?: string;
				} | null;
				if (!res.ok || body?.revision === undefined) {
					stuck = res.status === 409;
					throw new Error(body?.message ?? 'It was not saved.');
				}
				revision = body.revision;
			}
			problem = '';
		} catch (err) {
			unsaved = true;
			problem =
				err instanceof Error && !(err instanceof TypeError) && err.name !== 'TimeoutError'
					? err.message
					: 'The server did not answer, so the last change is not saved.';
		} finally {
			saving = false;
		}
	}
	function change(to: FightMap, back = false) {
		if (!back) past = [...past.slice(-99), map];
		map = to;
		unsaved = true;
		void save();
	}
	function attempt(work: () => FightMap) {
		try {
			const to = work();
			if (JSON.stringify(to) !== JSON.stringify(map)) change(to);
		} catch (err) {
			if (!(err instanceof FightError)) throw err;
			problem = err.message;
		}
	}
	const stroke = (runs: Run[]) => paint && attempt(() => paintMap(map, runs, paint!));
	const everywhere = () => stroke(Array.from({ length: map.h }, (_, y): Run => [0, y, map.w]));

	// ---- its picture -------------------------------------------------------------------------

	let choosing = $state(false);
	let sending = $state(false);
	function lay(picture: Picture) {
		attempt(() => ({ ...resizeMap(map, picture.w, picture.h), picture }));
		choosing = false;
	}
	const bare = () => attempt(() => ({ ...map, picture: undefined }));

	beforeNavigate((to) => {
		if (sending && !confirm('The picture is still being sent. Leave all the same?')) to.cancel();
		else if (
			(unsaved || saving) &&
			!confirm('The last change is not saved yet. Leave all the same?')
		)
			to.cancel();
	});
</script>

<svelte:head><title>{map.name} · Character Forge</title></svelte:head>

<p class="back"><a href={resolve('/maps')}>All maps</a></p>
<h1>{map.name}</h1>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

<section class="card">
	<div class="line">
		<button
			type="button"
			class={{ secondary: painting }}
			aria-pressed={painting}
			onclick={() => (painting = !painting)}
		>
			{painting ? 'Done painting' : 'Paint'}
		</button>
		<button
			type="button"
			class="secondary"
			disabled={!past.length}
			onclick={() => {
				const to = past.at(-1)!;
				past = past.slice(0, -1);
				change(to, true);
			}}
		>
			Undo
		</button>
		<span class="muted" role="status">
			{saving ? 'Saving …' : unsaved ? 'Not saved' : 'Saved'}
		</span>
		{#if problem}
			<span class="error" role="alert">{problem}</span>
			{#if unsaved && !stuck}
				<button type="button" class="link" onclick={save}>Try again</button>
			{/if}
		{/if}
	</div>
	{#if painting}
		<PaintTools bind:tool bind:paint pictured={Boolean(map.picture)} onall={everywhere} />
	{/if}
	{#if picturesSecret(map)}
		<p class="warn" role="note">Some squares are not told to players. {PICTURE_TELLS}</p>
	{/if}
	<Board
		{map}
		tiles={(size, x, y) =>
			resolve('/maps/picture/[id]/[size]/[x]/[y]', {
				id: map.picture!.id,
				size,
				x: String(x),
				y: String(y)
			})}
		gm
		tool={painting ? tool : undefined}
		onpaint={stroke}
	/>
</section>

<section class="card">
	<div class="line">
		<h2>Picture</h2>
		<button
			type="button"
			class="secondary"
			disabled={sending}
			aria-expanded={choosing}
			onclick={() => (choosing = !choosing)}
		>
			{choosing ? 'Never mind' : map.picture ? 'Another picture' : 'Put a picture under it'}
		</button>
		{#if map.picture && !choosing}
			<button type="button" class="link" onclick={bare}>Take the picture off</button>
		{/if}
	</div>
	{#if choosing}
		<PictureForm w={map.w} h={map.h} onpicture={lay} bind:busy={sending} />
	{:else if !map.picture}
		<p class="muted">
			A drawn map or a photograph, as PNG, JPEG or WebP. The squares go over it, and what you paint
			stays.
		</p>
	{/if}
</section>

<details>
	<summary>Name, size, copy, delete</summary>
	<form
		class="line"
		onsubmit={(e) => {
			e.preventDefault();
			const to = new FormData(e.currentTarget);
			const name = String(to.get('name')).trim();
			attempt(() => ({ ...resizeMap(map, Number(to.get('w')), Number(to.get('h'))), name }));
		}}
	>
		<input class="name" name="name" maxlength="120" required value={map.name} aria-label="Name" />
		<input
			type="number"
			name="w"
			min="1"
			max={MAX_SIDE}
			required
			value={map.w}
			aria-label="Width"
		/>
		by
		<input
			type="number"
			name="h"
			min="1"
			max={MAX_SIDE}
			required
			value={map.h}
			aria-label="Height"
		/>
		squares
		<button type="submit" class="secondary">Change</button>
	</form>
	<p class="muted">Squares are added or cut off at the right and the bottom.</p>
	<div class="line">
		<form method="POST" action="?/copy">
			<button type="submit" class="secondary">Make a copy</button>
		</form>
		<form
			method="POST"
			action="?/remove"
			onsubmit={(e) => {
				if (!confirm(`Delete ${map.name}? This cannot be undone.`)) e.preventDefault();
			}}
		>
			<button type="submit" class="secondary">Delete the map</button>
		</form>
	</div>
</details>

<style>
	h1,
	.back {
		margin: 0 0 0.5rem;
	}
	section {
		margin-bottom: 1rem;
	}
	h2,
	.muted {
		margin: 0;
	}
	h2 {
		font-size: 1.2rem;
	}
	.warn {
		font-weight: 600;
		margin: 0.4rem 0;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 0.75rem;
		align-items: center;
		margin-bottom: 0.6rem;
	}
	.line button {
		margin: 0;
	}
	.line input[type='number'] {
		width: 5.5rem;
	}
	.name {
		flex: 1 1 12rem;
		width: auto;
	}
	summary {
		cursor: pointer;
		margin-bottom: 0.6rem;
	}
</style>
