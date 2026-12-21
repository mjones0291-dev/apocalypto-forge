<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const s = $derived(data.settings);
	const dollars = (n: number) => `$${n.toFixed(2)}`;
	const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
	const ACCESS = [
		{ id: 'off', label: 'Nobody' },
		{ id: 'gm', label: 'Only you' },
		{ id: 'everyone', label: 'You and the players' }
	];
</script>

<svelte:head><title>AI · Character Forge</title></svelte:head>

<h1>AI writing</h1>
<p class="muted">
	Claude can write a character's looks, history and hooks, and can turn a sentence into choices for
	the generator. It never sets a number: the rules do that.
</p>
{#if form && 'message' in form}<p class="error" role="alert">{form.message}</p>{/if}

<section class="card">
	<h2>The key</h2>
	{#if data.key}
		<form method="POST" action="?/check" class="row">
			<span>An API key is set.</span>
			<button class="secondary" type="submit">Check that it works</button>
			{#if form && 'checked' in form}
				<span role="status" class={{ error: !form.ok }}>{form.checked}</span>
			{/if}
		</form>
	{:else}
		<p>
			There is no API key yet, so none of this is offered to anyone. Make one in the
			<a href="https://platform.claude.com/keys/api-keys" target="_blank" rel="noreferrer">
				Claude Console
			</a>, then add it on
			<a href="https://fly.io/apps/apocalypto-forge/secrets" target="_blank" rel="noreferrer">
				the site's secrets page at fly.io
			</a>
			under the name <code>ANTHROPIC_API_KEY</code>. The site restarts with it.
		</p>
	{/if}
</section>

<form method="POST" action="?/save">
	<section class="card">
		<h2>Who, and how much</h2>
		<fieldset>
			<legend>Who may use it</legend>
			{#each ACCESS as a (a.id)}
				<label class="check">
					<input type="radio" name="access" value={a.id} checked={s.access === a.id} />
					{a.label}
				</label>
			{/each}
		</fieldset>
		<label for="limit">Most to spend in a month, in dollars</label>
		<input
			id="limit"
			name="limit"
			class="num"
			type="number"
			min="0"
			max={data.maxLimit}
			step="0.5"
			required
			value={s.monthlyLimit}
		/>
		<p>
			{dollars(data.spending.month)} so far this month, by the Forge's own count.
			<span class="muted">
				A player may ask {data.daily} times a day. Set a limit in the Claude Console too: that one is
				Anthropic's, and is the one that binds.
			</span>
		</p>
		{#if data.spending.by.length}
			<ul>
				{#each data.spending.by as b (b.name)}
					<li>{b.name}: {b.calls} {b.calls === 1 ? 'request' : 'requests'}, {dollars(b.cost)}</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="card">
		<h2>What Claude knows of the setting</h2>
		<p class="muted">
			Sent with each description it writes, so shorter is cheaper: a few pages at most. Leave out
			the real names of people at the table.
		</p>
		<label for="playerNotes">Everyone may know this</label>
		<textarea
			id="playerNotes"
			name="playerNotes"
			rows="14"
			maxlength={data.maxNotes}
			value={s.playerNotes}></textarea>
		<p class="muted">{words(s.playerNotes)} words saved.</p>
		<label for="gmNotes">Only you know this</label>
		<p class="muted">
			Sent only for NPCs and monsters. It is never sent for a player character, even when you are
			the one asking, because its player reads the result.
		</p>
		<textarea id="gmNotes" name="gmNotes" rows="14" maxlength={data.maxNotes} value={s.gmNotes}
		></textarea>
		<p class="muted">{words(s.gmNotes)} words saved.</p>
		<button type="submit">Save</button>
	</section>
</form>

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		align-items: center;
	}
	.row button {
		margin: 0;
	}
	fieldset {
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem 1.1rem;
		border: 0;
		margin: 0;
		padding: 0;
	}
	legend {
		padding: 0;
		font-weight: 600;
		font-size: 0.9rem;
	}
	.check {
		margin: 0;
		font-weight: 400;
	}
	.num {
		width: 7rem;
	}
</style>
