<script lang="ts">
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<div class="narrow card">
	<h1>Character Forge</h1>
	<p class="muted">Apocalypto 2026. Invited players only.</p>
	<form method="POST">
		<label for="username">Username</label>
		<input
			id="username"
			name="username"
			autocomplete="username"
			required
			value={form?.username ?? ''}
		/>
		<label for="password">Password</label>
		<input id="password" name="password" type="password" autocomplete="current-password" required />
		{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
		<button type="submit">Sign in</button>
	</form>
	<p class="muted">Forgotten your password? The GM can send you a link to choose a new one.</p>
</div>
