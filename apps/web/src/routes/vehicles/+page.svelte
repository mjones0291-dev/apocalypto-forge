<script lang="ts">
	import { resolve } from '$app/paths';
	import { STATUS_NAMES } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const gm = $derived(data.user?.role === 'gm');
	const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' });
	const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
</script>

<svelte:head><title>Vehicles · Character Forge</title></svelte:head>

<div class="title">
	<h1>Vehicles</h1>
	<div class="links">
		{#if data.vehicles.length > 1}<a href={resolve('/vehicles/compare')}>Compare two</a>{/if}
		<a class="button" href={resolve('/vehicles/new')}>New design</a>
	</div>
</div>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

<section class="card">
	{#if data.vehicles.length}
		<div class="scroll">
			<table>
				<thead>
					<tr>
						<th>Name</th><th>Designer</th><th>Size</th><th>Moves</th><th>Toughness</th><th>
							Status
						</th>
					</tr>
				</thead>
				<tbody>
					{#each data.vehicles as v (v.id)}
						<tr>
							<td>
								<a href={resolve('/vehicles/[id]', { id: v.id })}>{v.name}</a>
								{#if v.visibility === 'party' && (gm || v.ownerId === data.user?.id)}
									<span class="tag">{v.gmOwned ? 'shown to players' : 'shared'}</span>
								{/if}
							</td>
							<td>{v.ownerId === data.user?.id ? 'You' : v.ownerName}</td>
							<td>{v.size}</td>
							<td>{v.moves}, {v.mph} mph</td>
							<td>{v.toughness}</td>
							<td>
								{STATUS_NAMES[v.status]}
								{#if v.asks}<span class="tag gm">Asks for advanced areas</span>{/if}
								{#if v.errors}<span class="tag bad">{plural(v.errors, 'rule problem')}</span>{/if}
								{#if v.approvals}
									<span class="tag gm">{plural(v.approvals, 'GM decision')}</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="muted">None yet. Start a design from a bare frame.</p>
	{/if}
</section>

{#if data.removed.length}
	<details>
		<summary>Removed vehicles ({data.removed.length})</summary>
		<ul>
			{#each data.removed as r (r.id)}
				<li>
					{r.name} <span class="muted">removed {date(r.at)}</span>
					<form method="POST" action="?/unremove" class="inline">
						<input type="hidden" name="id" value={r.id} />
						<button class="link" type="submit">Bring back</button>
					</form>
				</li>
			{/each}
		</ul>
	</details>
{/if}

<style>
	.title {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}
	.links {
		display: flex;
		align-items: center;
		gap: 1rem;
	}
	.title .button {
		margin: 0;
	}
	section {
		margin-bottom: 1rem;
	}
	.scroll {
		overflow-x: auto;
	}
</style>
