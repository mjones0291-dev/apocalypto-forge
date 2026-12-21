<script lang="ts">
	import { resolve } from '$app/paths';

	/** Where the chat command is served, and what to call what it holds. */
	let { from, what }: { from: string; what: string } = $props();

	let said = $state('');
	let failed = $state(false);
	async function copy() {
		said = '';
		failed = false;
		try {
			const res = await fetch(from);
			if (!res.ok) throw new Error();
			await navigator.clipboard.writeText(await res.text());
			said = `${what} copied. Paste it into the game's chat on Roll20 and press Enter.`;
		} catch {
			failed = true;
		}
	}
</script>

<button class="secondary" type="button" onclick={copy}>Copy for Roll20</button>
<span class="muted" role="status">
	{#if failed}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the caller resolved it -->
		The browser would not copy. <a href={from} target="_blank">Open the text</a> and copy all of it.
	{:else if said}
		{said} <a href={resolve('/gm/roll20')}>How it works</a>
	{/if}
</span>
