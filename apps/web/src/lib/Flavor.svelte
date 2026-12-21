<script lang="ts">
	import type { Proposal } from '#lib/server/flavor.ts';

	/** Ask for words about a character, then look them over and save what is worth keeping. */
	let { from, name, renames, pc }: { from: string; name: string; renames: boolean; pc: boolean } =
		$props();

	let wish = $state('');
	let busy = $state(false);
	let failed = $state('');
	let draft = $state<(Proposal & { name: string }) | null>(null);

	async function write() {
		busy = true;
		failed = '';
		try {
			const res = await fetch(from, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ wish })
			});
			const body = (await res.json().catch(() => null)) as (Proposal & { message?: string }) | null;
			if (res.ok && body) draft = { ...body, name };
			else failed = body?.message ?? 'Nothing came back. Try again.';
		} catch {
			failed = 'The Forge could not be reached. Try again.';
		}
		busy = false;
	}
</script>

<section class="card">
	<h2>Write a description</h2>
	<p class="muted">
		Claude writes looks, manner, a history and hooks from the sheet, and adds them after what is
		here already. Nothing is saved until you have read it.
	</p>
	<label for="wish">Anything it should include (optional)</label>
	<div class="ask">
		<input
			id="wish"
			bind:value={wish}
			maxlength="600"
			autocomplete="off"
			placeholder="Lost a brother at Hannibal; hates the river"
			onkeydown={(e) => {
				if (e.key === 'Enter' && !busy) write();
			}}
		/>
		<button class="secondary" type="button" onclick={write} disabled={busy}>
			{busy ? 'Writing…' : draft ? 'Write it again' : 'Write it'}
		</button>
	</div>
	<p role="status" class="muted">{busy ? 'This can take up to a minute.' : ''}</p>
	{#if failed}<p class="error" role="alert">{failed}</p>{/if}

	{#if draft}
		<form method="POST" action="?/words">
			<input type="hidden" name="base" value={draft.base} />
			{#if renames}
				<label for="words-name">Name</label>
				<input
					id="words-name"
					name="name"
					maxlength="120"
					required
					autocomplete="off"
					bind:value={draft.name}
				/>
				{#if draft.names.length}
					<p class="names">
						<span class="muted">Or:</span>
						{#each [name, ...draft.names].filter((n) => n !== draft?.name) as n (n)}
							<button class="link" type="button" onclick={() => draft && (draft.name = n)}>
								{n}
							</button>
						{/each}
					</p>
				{/if}
			{/if}
			<label for="words-concept">Who they are</label>
			<p class="muted hint">
				{pc ? 'The party sees this if the character is shared.' : 'Goes into the Roll20 Bio.'}
			</p>
			<textarea
				id="words-concept"
				name="concept"
				rows="6"
				maxlength="2000"
				bind:value={draft.concept}></textarea>
			<label for="words-ties">Ties</label>
			<textarea id="words-ties" name="ties" rows="3" maxlength="2000" bind:value={draft.ties}
			></textarea>
			<label for="words-notes">Notes</label>
			<p class="muted hint">
				{pc
					? 'For the player and the GM.'
					: "For the GM alone, and may draw on the GM's notes. Goes into the Roll20 GM notes."}
			</p>
			<textarea id="words-notes" name="notes" rows="12" maxlength="10000" bind:value={draft.notes}
			></textarea>
			<div class="ask">
				<button type="submit">Save</button>
				<button class="secondary" type="button" onclick={() => (draft = null)}>Discard</button>
			</div>
		</form>
	{/if}
</section>

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	.ask {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.ask input {
		flex: 1 1 260px;
		width: auto;
	}
	.ask button {
		margin: 0;
	}
	.hint {
		margin: 0 0 0.3rem;
		font-size: 0.9rem;
	}
	.names {
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem 0.9rem;
		margin: 0.4rem 0;
	}
	form .ask {
		margin-top: 0.8rem;
	}
</style>
