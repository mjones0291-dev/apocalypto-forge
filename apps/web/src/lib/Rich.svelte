<script lang="ts">
	/**
	 * Stat-block text with **bold** and *italic*. The parts are rendered as text, never as HTML:
	 * names, Hindrance details and power notes are typed by players and read by the GM.
	 */
	let { text }: { text: string } = $props();

	const parts = $derived(
		text
			.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/)
			.filter(Boolean)
			.map((p) => {
				const mark = p.match(/^(\*{1,2})([^*]+)\1$/);
				return { bold: mark?.[1] === '**', italic: mark?.[1] === '*', text: mark?.[2] ?? p };
			})
	);
</script>

{#each parts as p, i (i)}<span class={{ bold: p.bold, italic: p.italic }}>{p.text}</span>{/each}

<style>
	.bold {
		font-weight: 700;
	}
	.italic {
		font-style: italic;
	}
</style>
