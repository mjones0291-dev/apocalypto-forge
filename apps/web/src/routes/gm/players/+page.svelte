<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' });
	function status(i: (typeof data.invites)[number]): string {
		const who = i.joined.join(', ');
		if (i.many)
			return `${i.open ? 'Open until you turn it off' : 'Turned off'}. ${who ? `Joined: ${who}` : 'Nobody has joined yet'}.`;
		if (who) return `Used by ${who}`;
		return i.open && i.expiresAt ? `Open until ${date(i.expiresAt)}` : 'Expired';
	}
	const confirmed = (question: string) => (e: SubmitEvent) => {
		if (!confirm(question)) e.preventDefault();
	};
	/** "Their character and 2 vehicles pass to you." */
	function passing(u: { characters: number; vehicles: number }): string {
		const some = (n: number, word: string) => (n === 1 ? word : `${n} ${word}s`);
		const what = [
			...(u.characters ? [some(u.characters, 'character')] : []),
			...(u.vehicles ? [some(u.vehicles, 'vehicle')] : [])
		];
		return `Their ${what.join(' and ')} ${u.characters + u.vehicles === 1 ? 'passes' : 'pass'} to you.`;
	}
</script>

<svelte:head><title>Players · Character Forge</title></svelte:head>

<h1>Players</h1>
{#if form && 'message' in form}<p class="error" role="alert">{form.message}</p>{/if}
{#if form && 'removed' in form}<p role="status">{form.removed}'s account has been removed.</p>{/if}

<section class="card">
	<h2>Invite someone</h2>
	<form method="POST" action="?/invite">
		<label for="kind">Who is it for?</label>
		<select id="kind" name="kind">
			<option value="player">One player</option>
			<option value="group">A group of players, with one link for all of them</option>
			<option value="gm">Another GM</option>
		</select>
		<label for="note">A note for yourself</label>
		<input id="note" name="note" maxlength="120" placeholder="e.g. Will, for Waylon" />
		<button type="submit">Create invitation link</button>
	</form>
	{#if form && 'link' in form && form.link}
		<p>
			{#if form.expiresAt}
				<strong>Send this link{form.note ? ` to ${form.note}` : ''}.</strong> It works once and
				expires on {date(form.expiresAt)}. The account made with it does not expire.
			{:else}
				<strong>Send this link to everyone in the group.</strong> Each makes an account of their own.
				Anyone who has the link can join, so turn it off below when everyone is in.
			{/if}
			It will not be shown again.
		</p>
		<code class="token">{form.link}</code>
	{/if}
</section>

<section class="card" style="margin-top: 1rem">
	<h2>Accounts</h2>
	<p class="muted">
		Accounts do not expire. For someone who has forgotten their password, make a link with which
		they can choose a new one.
	</p>
	{#if form && 'resetLink' in form && form.resetLink}
		<p>
			<strong>Send this link to {form.name}, and to nobody else.</strong> Whoever opens it can take
			over the account. It works once and expires on {date(form.expiresAt)}. It will not be shown
			again.
		</p>
		<code class="token">{form.resetLink}</code>
	{/if}
	<table class="accounts">
		<thead>
			<tr><th>Name</th><th>Username</th><th>Role</th><th>Joined</th><th>Password</th><th></th></tr>
		</thead>
		<tbody>
			{#each data.users as u (u.id)}
				<tr>
					<td>{u.displayName}</td><td>{u.username}</td><td>
						{u.role === 'gm' ? 'GM' : 'Player'}
					</td><td>{date(u.createdAt)}</td>
					<td>
						<form method="POST" action="?/reset">
							<input type="hidden" name="id" value={u.id} />
							<button class="link" type="submit" aria-label="Make a reset link for {u.displayName}">
								{data.resets[u.id] ? 'Make another link' : 'Make a reset link'}
							</button>
							{#if data.resets[u.id]}
								<button
									class="link"
									type="submit"
									formaction="?/cancelReset"
									aria-label="Cancel the reset link for {u.displayName}"
								>
									Cancel
								</button>
								<span class="muted">Link open until {date(data.resets[u.id]!)}</span>
							{/if}
						</form>
					</td>
					<td>
						{#if u.id === data.me}
							<span class="muted">You</span>
						{:else}
							<details>
								<summary>Remove</summary>
								<form
									method="POST"
									action="?/remove"
									onsubmit={confirmed(`Remove ${u.displayName}'s account? This cannot be undone.`)}
								>
									<input type="hidden" name="id" value={u.id} />
									<p class="muted">
										{u.displayName} is signed out and cannot sign in again.
										{#if u.characters || u.vehicles}{passing(u)}{/if}
										To keep them from coming back, turn off any group link they have.
									</p>
									{#if u.characters || u.vehicles}
										<label class="check">
											<input type="checkbox" name="shelve" />
											Take {u.characters + u.vehicles === 1 ? 'it' : 'them'} off the list too (you can
											bring
											{u.characters + u.vehicles === 1 ? 'it' : 'them'} back)
										</label>
									{/if}
									<button type="submit">Remove {u.displayName}</button>
								</form>
							</details>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</section>

<section class="card" style="margin-top: 1rem">
	<h2>Invitations</h2>
	{#if data.invites.length === 0}
		<p class="muted">None yet.</p>
	{:else}
		<table>
			<thead><tr><th>For</th><th>Role</th><th>Status</th><th></th></tr></thead>
			<tbody>
				{#each data.invites as i (i.id)}
					<tr>
						<td>{i.note || '—'}</td>
						<td>{i.role === 'gm' ? 'GM' : 'Player'}</td>
						<td>{status(i)}</td>
						<td>
							{#if i.open}
								<form method="POST" action="?/close">
									<input type="hidden" name="id" value={i.id} />
									<button class="link" type="submit">Turn off</button>
								</form>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>

<style>
	summary {
		cursor: pointer;
		color: var(--accent);
	}
	details[open] {
		max-width: 18rem;
	}
	.check {
		font-weight: 400;
	}
	/* On a phone each account is a block of lines, not a row of columns. */
	@media (max-width: 640px) {
		.accounts thead {
			display: none;
		}
		.accounts tbody,
		.accounts tr,
		.accounts td {
			display: block;
		}
		.accounts tr {
			padding: 0.5rem 0;
			border-bottom: 1px solid var(--rule);
		}
		.accounts td {
			padding: 0.1rem 0;
			border: 0;
		}
		.accounts td:first-child {
			font-weight: 700;
		}
		details[open] {
			max-width: none;
		}
	}
</style>
