<script lang="ts">
	import { resolve } from '$app/paths';
	import Issues from '#lib/builder/Issues.svelte';
	import { STATUS_NAMES } from '#lib/format.ts';
	import Profile from '#lib/vehicle/Profile.svelte';
	import Worksheet from '#lib/vehicle/Worksheet.svelte';
	import { areaList } from '#lib/vehicle/words.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const v = $derived(data.vehicle);
	const gm = $derived(data.user?.role === 'gm');
	const problems = $derived(
		(v.issues ?? []).filter((i) => i.severity !== 'approval' && i.code !== 'advanced-asked')
	);
	const waiting = $derived((v.issues ?? []).filter((i) => i.severity === 'approval' && i.ref));
	const errors = $derived(problems.filter((i) => i.severity === 'error').length);
	const shared = $derived(v.visibility === 'party');
	const when = (ms: number) =>
		new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

	let copied = $state('');
	async function copy(what: string, text: string) {
		try {
			await navigator.clipboard.writeText(text);
			copied = `${what} copied.`;
		} catch {
			copied = 'The browser would not copy; select the text instead.';
		}
	}
	const confirmed = (question: string) => (e: SubmitEvent) => {
		if (!confirm(question)) e.preventDefault();
	};
</script>

<svelte:head><title>{v.name} · Character Forge</title></svelte:head>

<div class="title">
	<div>
		<h1>{v.name}</h1>
		<p class="muted">
			{v.ownerName} · {STATUS_NAMES[v.status]}
			{#if shared}· {v.gmOwned ? 'shown to players' : 'shared with the party'}{/if}
		</p>
	</div>
	{#if v.canEdit}
		<a class="button" href={resolve('/vehicles/[id]/edit', { id: v.id })}>
			{v.status === 'approved' && !gm ? 'Loads and notes' : 'Edit'}
		</a>
	{/if}
</div>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

<section class="card">
	<Profile p={v.profile} />
	<div class="actions">
		<a class="button secondary" href={resolve('/vehicles/[id]/sheet', { id: v.id })}>
			Printable sheet
		</a>
		<a class="button secondary" href="{resolve('/vehicles/compare')}?a={v.id}">Compare</a>
		<button class="secondary" type="button" onclick={() => copy('Profile', v.text)}>
			Copy text
		</button>
		<button class="secondary" type="button" onclick={() => copy('Markdown', v.markdown)}>
			Copy Markdown
		</button>
		<form method="POST" action="?/copy">
			<button class="secondary" type="submit">Make a copy</button>
		</form>
		<span class="muted" role="status">{copied}</span>
	</div>
</section>

{#if v.canEdit}
	{#if v.loadOptions?.length || v.dimensions || v.concept || v.appearance || v.notes}
		<section class="card">
			{#if v.loadOptions?.length}
				<p><strong>Can be loaded with:</strong> {v.loadOptions.join(', ')}.</p>
			{/if}
			{#if v.dimensions}<p><strong>Dimensions:</strong> {v.dimensions}</p>{/if}
			{#if v.concept}<p class="pre">{v.concept}</p>{/if}
			{#if v.appearance}<p class="pre"><strong>Appearance:</strong> {v.appearance}</p>{/if}
			{#if v.notes}<p class="pre"><strong>Notes:</strong> {v.notes}</p>{/if}
		</section>
	{/if}

	{#if v.worksheet}
		<section class="card">
			<h2>Weight and range</h2>
			<Worksheet w={v.worksheet} />
		</section>
	{/if}

	{#if v.asked}
		<section class="card">
			<h2>Advanced areas asked for</h2>
			{#if v.asked.add.length}<p>To have: {areaList(v.asked.add)}.</p>{/if}
			{#if v.asked.remove.length}<p>To give up: {areaList(v.asked.remove)}.</p>{/if}
			<p class="muted">
				It uses {v.asked.used} of {v.asked.total} slots now, and {v.asked.then} if this is granted.
			</p>
			{#if gm}
				<form method="POST" action="?/areas" class="answer">
					<button type="submit" name="agree" value="yes">Grant</button>
					<button class="secondary" type="submit" name="agree" value="no">Refuse</button>
				</form>
			{:else}
				<p class="muted">Nothing changes until the GM answers.</p>
			{/if}
		</section>
	{/if}

	{#if waiting.length}
		<section class="card">
			<h2>For the GM to decide</h2>
			{#each waiting as i (i.ref)}
				<div class="decision">
					<p>{i.message}</p>
					{#if gm}
						<form method="POST" action="?/allow">
							<input type="hidden" name="ref" value={i.ref} />
							<input
								name="reason"
								aria-label="Reason"
								placeholder="Why it is allowed"
								maxlength="300"
							/>
							<button type="submit">Allow</button>
						</form>
					{/if}
				</div>
			{/each}
		</section>
	{/if}

	{#if problems.length}
		<section class="card">
			<h2>Rules check</h2>
			<Issues issues={problems} />
		</section>
	{/if}

	{#if v.gmNotes !== undefined}
		<section class="card">
			<h2>GM's notes</h2>
			<form method="POST" action="?/gmnotes">
				<textarea name="notes" rows="4" maxlength="10000" aria-label="GM's notes" value={v.gmNotes}
				></textarea>
				<p class="muted">No player sees these, or is told of them, whoever owns the vehicle.</p>
				<button class="secondary" type="submit">Save notes</button>
			</form>
		</section>
	{/if}

	<section class="card">
		<h2>Manage</h2>
		<div class="actions">
			{#if v.status === 'draft' && !gm}
				<form method="POST" action="?/submit">
					<button type="submit" disabled={errors > 0 || !!v.asked}>Submit to the GM</button>
				</form>
			{:else if v.status === 'submitted'}
				<form method="POST" action="?/withdraw">
					<button class="secondary" type="submit">Take back to draft</button>
				</form>
			{/if}
			{#if gm && v.status !== 'approved'}
				<form method="POST" action="?/approve">
					<button type="submit" disabled={errors + waiting.length > 0 || !!v.asked}>
						Approve and lock
					</button>
				</form>
			{:else if gm}
				<form method="POST" action="?/reopen">
					<button class="secondary" type="submit">Reopen</button>
				</form>
			{/if}
			<form method="POST" action="?/share">
				<input type="hidden" name="visibility" value={shared ? 'owner' : 'party'} />
				<button class="secondary" type="submit">
					{#if shared}{v.gmOwned ? 'Hide from players' : 'Stop sharing'}
					{:else}{v.gmOwned ? 'Show to players' : 'Share with the party'}{/if}
				</button>
			</form>
			{#if gm || v.status !== 'approved'}
				<form
					method="POST"
					action="?/remove"
					onsubmit={confirmed(`Remove ${v.name}? The GM can bring it back.`)}
				>
					<button class="secondary" type="submit">Remove</button>
				</form>
			{/if}
		</div>
		{#if v.status === 'draft' && !gm && (errors || v.asked)}
			<p class="muted">
				{v.asked
					? 'The GM must answer about the advanced areas before you can submit it.'
					: 'Fix the rule problems above before submitting.'}
			</p>
		{/if}
		<p class="muted">
			{shared
				? 'Every player can see its profile and slot table, and copy the design, but not its words, its weight and range, or what is asked for.'
				: v.gmOwned
					? 'Players cannot see this vehicle unless you show it.'
					: `Only ${gm ? `you and ${v.ownerName}` : 'you and the GM'} can see this vehicle, unless one of you shares it.`}
		</p>
		{#if gm}
			<form method="POST" action="?/assign" class="row">
				<label for="owner">Owner</label>
				<select id="owner" name="owner">
					{#each data.players as p (p.id)}
						<option value={p.id} selected={p.id === v.ownerId}>{p.name}</option>
					{/each}
				</select>
				<button class="secondary" type="submit">Assign</button>
			</form>
		{/if}
	</section>

	<details>
		<summary>Versions ({v.versions?.length ?? 0})</summary>
		<ul>
			{#each v.versions ?? [] as x, i (x.version)}
				<li>
					Version {x.version}, {when(x.createdAt)}, by {x.by}
					{#if i > 0}
						<form
							method="POST"
							action="?/restore"
							class="inline"
							onsubmit={confirmed(`Bring back version ${x.version}? It is saved as a new version.`)}
						>
							<input type="hidden" name="version" value={x.version} />
							<button class="link" type="submit">Bring back</button>
						</form>
					{:else}<span class="muted">(current)</span>{/if}
				</li>
			{/each}
		</ul>
	</details>
{/if}

<style>
	.title {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
	}
	h1 {
		margin-bottom: 0;
	}
	h2 {
		margin-top: 0;
	}
	.title p {
		margin-top: 0.25rem;
	}
	section {
		margin-bottom: 1rem;
	}
	.actions,
	.answer {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-top: 0.75rem;
	}
	.actions button,
	.actions .button,
	.answer button {
		margin-top: 0;
	}
	.pre {
		white-space: pre-wrap;
	}
	.decision {
		border-top: 1px solid var(--rule);
		padding: 0.5rem 0;
	}
	.decision p {
		margin: 0 0 0.4rem;
	}
	.decision form,
	.row {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	.decision button,
	.row button,
	.row label {
		margin: 0;
	}
	.row {
		margin-top: 1rem;
		max-width: 460px;
	}
</style>
