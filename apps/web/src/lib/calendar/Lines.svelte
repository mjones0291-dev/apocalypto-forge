<script lang="ts">
	/** What the log has about one thing, on that thing's own page. */
	import { resolve } from '$app/paths';
	import type { LogLine } from '#lib/server/log.ts';
	import { whenText } from './words.ts';

	interface Props {
		lines: LogLine[];
		preview?: boolean;
		/** For the GM: what a new entry would be about, as "entry:abc". */
		about?: string;
	}
	let { lines, preview = false, about }: Props = $props();
	const as = $derived(preview ? '?as=player' : '');
</script>

{#if lines.length || about}
	<section class="card">
		<h2>In the log</h2>
		{#if lines.length}
			<ul>
				{#each lines as l (l.id)}
					<li>
						<span class="muted">{whenText(l)}:</span>
						<a href="{resolve('/calendar/[date]', { date: l.date })}{as}#{l.id}">{l.title}</a>
					</li>
				{/each}
			</ul>
		{/if}
		{#if about}
			<p><a href="{resolve('/calendar/log/new')}?about={about}">Write an entry about it</a></p>
		{/if}
	</section>
{/if}

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	ul {
		margin: 0;
		padding-left: 1.25rem;
	}
	p {
		margin: 0.5rem 0 0;
	}
</style>
