<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<div class="narrow card">
	<h1>Join the Character Forge</h1>
	{#if !data.valid}
		<p class="error">
			This invitation has expired or has already been used. Ask the GM for a new link.
		</p>
		<a href={resolve('/login')}>Sign in instead</a>
	{:else}
		<p class="muted">
			You have been invited as {data.role === 'gm' ? 'a GM' : 'a player'}. Choose a username and
			password.
		</p>
		<form method="POST">
			<label for="username">Username</label>
			<input
				id="username"
				name="username"
				autocomplete="username"
				required
				value={form?.username ?? ''}
			/>
			<label for="displayName">Name shown to others</label>
			<input id="displayName" name="displayName" required value={form?.displayName ?? ''} />
			<label for="password">Password (at least 10 characters)</label>
			<input
				id="password"
				name="password"
				type="password"
				autocomplete="new-password"
				minlength="10"
				required
			/>
			<label for="confirm">Confirm password</label>
			<input
				id="confirm"
				name="confirm"
				type="password"
				autocomplete="new-password"
				minlength="10"
				required
			/>
			{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
			<button type="submit">Create account</button>
		</form>
	{/if}
</div>
