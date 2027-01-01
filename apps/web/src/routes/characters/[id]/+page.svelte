<script lang="ts">
	import { resolve } from '$app/paths';
	import Lines from '#lib/calendar/Lines.svelte';
	import Issues from '#lib/builder/Issues.svelte';
	import { kindName, STATUS_NAMES } from '#lib/format.ts';
	import Flavor from '#lib/Flavor.svelte';
	import Rich from '#lib/Rich.svelte';
	import Roll20Copy from '#lib/Roll20Copy.svelte';
	import Standing from '#lib/Standing.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const c = $derived(data.character);
	const gm = $derived(data.user?.role === 'gm');
	/** Shown by the GM, rather than shared by a player. */
	const theGms = $derived(c.kind !== 'pc' || c.ownerRole === 'gm');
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
			{#if c.kind === 'pc'}
				{c.rank}, {c.advances} Advances{c.openAdvances ? `, ${c.openAdvances} open` : ''} · {c.ownerName}
				· {STATUS_NAMES[c.status]}
			{:else}
				{kindName(c)}{c.advances
					? `, ${c.advances} ${c.advances === 1 ? 'Advance' : 'Advances'}`
					: ''}{data.source ? ` · ${data.source}` : ''}
			{/if}
			{#if c.visibility === 'party'}· {theGms ? 'shown to players' : 'shared with the party'}{/if}
		</p>
	</div>
	{#if data.canEdit && (data.buildable || gm)}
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
		<a class="button secondary" href={resolve('/characters/[id]/sheet', { id: c.id })}>
			Printable sheet
		</a>
		{#if gm}
			<Roll20Copy from={resolve('/characters/[id]/roll20', { id: c.id })} what={c.name} />
		{/if}
		<span class="muted" role="status">{copied}</span>
	</div>
</section>

{#if data.condition}
	{#key c.id}
		<Standing
			condition={data.condition}
			to={resolve('/characters/[id]/state', { id: c.id })}
			{gm}
		/>
	{/key}
{/if}

{#if data.background || data.concept || data.ties || data.notes}
	<section class="card">
		{#if data.background}<p><strong>Background:</strong> {data.background}</p>{/if}
		{#if data.concept}<p class="pre">{data.concept}</p>{/if}
		{#if data.ties}<p class="pre"><strong>Ties:</strong> {data.ties}</p>{/if}
		{#if data.notes}<p class="pre"><strong>Notes:</strong> {data.notes}</p>{/if}
	</section>
{/if}

{#if data.belongs.length}
	<section class="card">
		<h2>Places and organizations</h2>
		<ul class="belongs">
			{#each data.belongs as b (b.id)}
				<li>
					<a href={resolve('/world/[id]', { id: b.id })}>{b.name}</a>{b.role ? `, ${b.role}` : ''}
				</li>
			{/each}
		</ul>
	</section>
{/if}

<Lines lines={data.log} />

{#if data.ai}
	<Flavor
		from={resolve('/characters/[id]/flavor', { id: c.id })}
		name={c.name}
		renames={gm || c.status !== 'approved'}
		pc={c.kind === 'pc'}
	/>
{/if}

{#if data.canEdit}
	{#if data.implants}
		<section class="card">
			<h2>Implants asked for</h2>
			{#if data.implants.added.length}
				<p>Put in: {data.implants.added.join('; ')}.</p>
			{/if}
			{#if data.implants.removed.length}
				<p>Take out: {data.implants.removed.join('; ')}.</p>
			{/if}
			{#each data.implants.breaks as text, n (n)}<p class="muted">With them: {text}</p>{/each}
			{#if gm}
				<div class="decision">
					<form method="POST" action="?/implants">
						<button type="submit" name="agree" value="yes">Agree</button>
						<button class="secondary" type="submit" name="agree" value="no">Refuse</button>
					</form>
				</div>
			{:else}
				<p class="muted">Nothing changes until the GM agrees.</p>
			{/if}
		</section>
	{/if}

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

	{#if data.groups}
		<section class="card">
			<h2>Groups</h2>
			{#each data.groups.filter((g) => g.count) as g (g.id)}
				<form method="POST" action="?/group" class="member">
					<input type="hidden" name="group" value={g.id} />
					<input type="hidden" name="count" value="0" />
					<a href={resolve('/groups/[id]', { id: g.id })}>{g.name}</a>
					{#if g.count > 1}<span class="muted">× {g.count}</span>{/if}
					<button class="link" type="submit" aria-label="Take out of {g.name}">Take out</button>
				</form>
			{/each}
			{#if data.groups.some((g) => !g.count)}
				<form method="POST" action="?/group" class="row">
					<label for="group">Add to</label>
					<select id="group" name="group">
						{#each data.groups.filter((g) => !g.count) as g (g.id)}
							<option value={g.id}>{g.name}</option>
						{/each}
					</select>
					{#if c.kind === 'pc'}
						<input type="hidden" name="count" value="1" />
					{:else}
						<input
							class="num"
							name="count"
							type="number"
							min="1"
							max="999"
							required
							value="1"
							aria-label="How many"
						/>
					{/if}
					<button class="secondary" type="submit">Add</button>
				</form>
			{:else if !data.groups.length}
				<p class="muted">
					No groups yet. <a href={resolve('/groups')}>Make one</a> for the party, a faction or an encounter.
				</p>
			{/if}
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
			{/if}
			<form method="POST" action="?/share">
				<input
					type="hidden"
					name="visibility"
					value={c.visibility === 'party' ? 'owner' : 'party'}
				/>
				<button class="secondary" type="submit">
					{#if c.visibility === 'party'}{theGms ? 'Hide from players' : 'Stop sharing'}
					{:else}{theGms ? 'Show to players' : 'Share with the party'}{/if}
				</button>
			</form>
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
		{#if theGms}
			<p class="muted">
				{c.visibility === 'party'
					? 'Every player can open this sheet. They do not see its ties or notes.'
					: 'Players cannot see this character. If you show it, they see the whole sheet, but not its ties or notes.'}
			</p>
		{:else if gm}
			<p class="muted">
				{c.visibility === 'party'
					? `Every player can open this sheet, but not its ties or notes. You or ${c.ownerName} can stop sharing it.`
					: `Only you and ${c.ownerName} can see this character, unless one of you shares it.`}
			</p>
		{:else}
			<p class="muted">
				{c.visibility === 'party'
					? 'Every player can open this sheet, but not its ties or notes. You can stop sharing at any time.'
					: 'Only you and the GM can see this character, unless one of you shares it.'}
			</p>
		{/if}
		{#if gm && c.kind === 'pc'}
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
	.actions :global(button),
	.actions .button {
		margin-top: 0;
	}
	.pre {
		white-space: pre-wrap;
	}
	.belongs {
		margin: 0;
		padding-left: 1.25rem;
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
	.row label {
		white-space: nowrap;
	}
	.num {
		width: 5rem;
	}
	.member {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
	}
</style>
