<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Groups · Character Forge</title></svelte:head>

<h1>Groups</h1>
<p class="muted">
	The party, a faction, or an encounter with its numbers. A group copies into Roll20 all at once.
</p>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

{#if data.groups.length}
	<section class="card">
		<table>
			<thead><tr><th>Group</th><th>In it</th><th>Notes</th></tr></thead>
			<tbody>
				{#each data.groups as g (g.id)}
					<tr>
						<td><a href={resolve('/groups/[id]', { id: g.id })}>{g.name}</a></td>
						<td>{g.total}</td>
						<td class="muted">{g.notes.slice(0, 120)}{g.notes.length > 120 ? '…' : ''}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
{/if}

<section class="card">
	<h2>New group</h2>
	<form method="POST" action="?/create" class="row">
		<input
			name="name"
			aria-label="Name of the group"
			placeholder="The party, or Covenant patrol"
			maxlength="120"
			required
			autocomplete="off"
		/>
		<button type="submit">Create</button>
	</form>
</section>

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	.row {
		display: flex;
		gap: 0.5rem;
	}
	.row button {
		margin: 0;
	}
</style>
