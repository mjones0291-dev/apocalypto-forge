<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' });
	function status(i: (typeof data.invites)[number]): string {
		if (i.used_at) return `Used by ${i.used_by_name ?? 'unknown'} on ${date(i.used_at)}`;
		if (i.expires_at <= data.now) return 'Expired';
		return `Open until ${date(i.expires_at)}`;
	}
</script>

<h1>Players</h1>

<section class="card">
	<h2>Invite someone</h2>
	<form method="POST" action="?/invite">
		<label for="note">Who is it for? (a note for you)</label>
		<input id="note" name="note" maxlength="120" placeholder="e.g. Will, for Waylon" />
		<label for="role">Role</label>
		<select id="role" name="role">
			<option value="player">Player</option>
			<option value="gm">GM</option>
		</select>
		<button type="submit">Create invitation link</button>
	</form>
	{#if form && 'link' in form && form.link}
		<p>
			<strong>Send this link{form.note ? ` to ${form.note}` : ''}.</strong> It works once and
			expires on {date(form.expiresAt)}. It will not be shown again.
		</p>
		<code class="token">{form.link}</code>
	{/if}
</section>

<section class="card" style="margin-top: 1rem">
	<h2>Accounts</h2>
	<table>
		<thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Joined</th></tr></thead>
		<tbody>
			{#each data.users as u (u.id)}
				<tr>
					<td>{u.displayName}</td><td>{u.username}</td><td>
						{u.role === 'gm' ? 'GM' : 'Player'}
					</td><td>{date(u.createdAt)}</td>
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
							{#if !i.used_at && i.expires_at > data.now}
								<form method="POST" action="?/revoke">
									<input type="hidden" name="id" value={i.id} />
									<button class="link" type="submit">Revoke</button>
								</form>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>
