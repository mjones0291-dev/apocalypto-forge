<script lang="ts">
	import '../app.css';
	import { resolve } from '$app/paths';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
</script>

<svelte:head>
	<title>Apocalypto Character Forge</title>
</svelte:head>

{#if data.user}
	<header>
		<nav>
			<a class="brand" href={resolve('/')}>Character Forge</a>
			<a href={resolve('/')}>Roster</a>
			<a href={resolve('/generate')}>Generate</a>
			<a href={resolve('/world')}>World</a>
			<a href={resolve('/calendar')}>Calendar</a>
			<a href={resolve('/vehicles')}>Vehicles</a>
			{#if data.user.role === 'gm'}
				<a href={resolve('/bestiary')}>Bestiary</a>
				<a href={resolve('/groups')}>Groups</a>
				<a href={resolve('/fights')}>Fights</a>
				<a href={resolve('/maps')}>Maps</a>
				<a href={resolve('/gm/players')}>Players</a>
				<a href={resolve('/gm/roll20')}>Roll20</a>
				<a href={resolve('/gm/ai')}>AI</a>
			{:else}
				<a href={resolve('/fight')}>Fight</a>
			{/if}
			<span class="spacer"></span>
			<span class="who">{data.user.displayName}{data.user.role === 'gm' ? ' (GM)' : ''}</span>
			<form method="POST" action="/logout">
				<button class="link" type="submit">Sign out</button>
			</form>
		</nav>
	</header>
{/if}

<main>
	{@render children()}
</main>

<style>
	header {
		background: var(--ink);
		color: var(--paper);
	}
	nav {
		max-width: 960px;
		margin: 0 auto;
		padding: 0.6rem 1rem;
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 1.25rem;
		align-items: center;
	}
	nav a {
		color: var(--paper);
		text-decoration: none;
	}
	.brand {
		font-family: Georgia, serif;
		font-weight: 700;
		color: #c9a24a;
	}
	.spacer {
		flex: 1;
	}
	@media print {
		header {
			display: none;
		}
	}
	.who {
		font-size: 0.9rem;
		opacity: 0.8;
	}
	nav :global(button.link) {
		color: var(--paper);
	}
</style>
