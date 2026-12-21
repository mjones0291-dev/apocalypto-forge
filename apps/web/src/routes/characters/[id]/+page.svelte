<script lang="ts">
	import { resolve } from '$app/paths';
	import Issues from '#lib/builder/Issues.svelte';
	import { STATUS_NAMES } from '#lib/format.ts';
	import Rich from '#lib/Rich.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const c = $derived(data.character);
	const gm = $derived(data.user?.role === 'gm');
	const problems = $derived((data.issues ?? []).filter((i) => i.severity !== 'approval'));
	const waiting = $derived((data.issues ?? []).filter((i) => i.severity === 'approval' && i.ref));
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

<svelte:head><title>{c.name} · Character Forge</title></svelte:head>

<div class="title">
	<div>
		<h1>{c.name}</h1>
		<p class="muted">
			{c.rank}, {c.advances} Advances{c.openAdvances ? `, ${c.openAdvances} open` : ''} · {c.ownerName}
			{#if c.kind === 'pc'}· {STATUS_NAMES[c.status]}{/if}
			{#if c.visibility === 'party'}· shared with the party{/if}
		</p>
	</div>
	{#if data.canEdit && data.buildable}
		<a class="button" href={resolve('/characters/[id]/edit', { id: c.id })}>
			{c.openAdvances && c.status !== 'approved' ? 'Choose Advances' : 'Edit'}
		</a>
	{/if}
</div>
{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}

<section class="card sheet">
	{#each data.block.lines as line (line.key)}<p><Rich text={line.text} /></p>{/each}
	<div class="actions">
		<button class="secondary" type="button" onclick={() => copy('Stat block', data.text)}>
			Copy text
		</button>
		<button class="secondary" type="button" onclick={() => copy('Markdown', data.markdown)}>
			Copy Markdown
		</button>
		<button class="secondary" type="button" onclick={() => copy('One paragraph', data.compact)}>
			Copy as one paragraph
		</button>
		<span class="muted" role="status">{copied}</span>
	</div>
</section>

{#if data.background || data.concept || data.ties || data.notes}
	<section class="card">
		{#if data.background}<p><strong>Background:</strong> {data.background}</p>{/if}
		{#if data.concept}<p class="pre">{data.concept}</p>{/if}
		{#if data.ties}<p class="pre"><strong>Ties:</strong> {data.ties}</p>{/if}
		{#if data.notes}<p class="pre"><strong>Notes:</strong> {data.notes}</p>{/if}
	</section>
{/if}

{#if data.canEdit}
	{#if waiting.length}
		<section class="card">
			<h2>For the GM to decide</h2>
			{#each waiting as i, n (n)}
				<div class="decision">
					<p>
						{i.message}{#if i.at}<span class="muted"> ({i.at})</span>{/if}
					</p>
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

	<section class="card">
		<h2>Manage</h2>
		<div class="actions">
			{#if c.kind === 'pc'}
				{#if c.status === 'draft' && !gm}
					<form method="POST" action="?/submit">
						<button type="submit" disabled={c.errors > 0}>Submit to the GM</button>
					</form>
				{:else if c.status === 'submitted'}
					<form method="POST" action="?/withdraw">
						<button class="secondary" type="submit">Take back to draft</button>
					</form>
				{/if}
				{#if gm && c.status !== 'approved'}
					<form method="POST" action="?/approve">
						<button type="submit" disabled={c.errors + c.approvals > 0}>Approve and lock</button>
					</form>
				{/if}
				{#if gm && c.status === 'approved'}
					<form method="POST" action="?/reopen">
						<button class="secondary" type="submit">Reopen</button>
					</form>
				{/if}
				{#if gm && data.buildable}
					<form method="POST" action="?/grant">
						<button class="secondary" type="submit">Grant an Advance</button>
					</form>
				{/if}
				<form method="POST" action="?/share">
					<input
						type="hidden"
						name="visibility"
						value={c.visibility === 'party' ? 'owner' : 'party'}
					/>
					<button class="secondary" type="submit">
						{c.visibility === 'party' ? 'Stop sharing' : 'Share with the party'}
					</button>
				</form>
			{/if}
			{#if gm}
				<form method="POST" action="?/clone">
					<button class="secondary" type="submit">Make a copy</button>
				</form>
			{/if}
			{#if gm || c.status !== 'approved'}
				<form
					method="POST"
					action="?/remove"
					onsubmit={confirmed(`Remove ${c.name} from the roster? The GM can bring them back.`)}
				>
					<button class="secondary" type="submit">Remove</button>
				</form>
			{/if}
		</div>
		{#if c.kind === 'pc' && c.status === 'draft' && c.errors > 0}
			<p class="muted">Fix the rule problems above before submitting.</p>
		{:else if c.kind === 'pc' && c.status === 'draft' && c.openAdvances}
			<p class="muted">
				Advances are still open. Approval locks the character, so choose them first, or ask the GM
				to reopen it later.
			</p>
		{/if}
		{#if gm}
			<form method="POST" action="?/assign" class="row">
				<label for="owner">Player</label>
				<select id="owner" name="owner">
					{#each data.players as p (p.id)}
						<option value={p.id} selected={p.id === c.ownerId}>{p.name}</option>
					{/each}
				</select>
				<button class="secondary" type="submit">Assign</button>
			</form>
		{/if}
	</section>

	<details>
		<summary>Versions ({data.versions?.length ?? 0})</summary>
		<ul>
			{#each data.versions ?? [] as v, i (v.version)}
				<li>
					Version {v.version}, {when(v.createdAt)}, by {v.by}
					{#if i > 0}
						<form
							method="POST"
							action="?/restore"
							class="inline"
							onsubmit={confirmed(`Bring back version ${v.version}? It is saved as a new version.`)}
						>
							<input type="hidden" name="version" value={v.version} />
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
	.sheet p {
		margin: 0 0 0.5rem;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-top: 0.75rem;
	}
	.actions button {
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
