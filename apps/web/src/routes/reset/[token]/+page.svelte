<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>New password · Character Forge</title></svelte:head>

<div class="narrow card">
	<h1>Choose a new password</h1>
	{#if !data.username}
		<p class="error">This link has expired or has already been used. Ask the GM for a new one.</p>
		<a href={resolve('/login')}>Sign in instead</a>
	{:else}
		<p class="muted">
			Your username is <strong>{data.username}</strong>. Any other device you are signed in on will
			be signed out.
		</p>
		<form method="POST">
			<input type="hidden" name="username" autocomplete="username" value={data.username} />
			<label for="password">New password (at least 10 characters)</label>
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
			<button type="submit">Save and sign in</button>
		</form>
	{/if}
</div>
