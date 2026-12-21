<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let copied = $state('');
	async function copy() {
		try {
			await navigator.clipboard.writeText(data.script);
			copied = 'Script copied.';
		} catch {
			copied = 'The browser would not copy; select the script below instead.';
		}
	}
</script>

<svelte:head><title>Roll20 · Character Forge</title></svelte:head>

<h1>Roll20</h1>
<p>
	Characters go from the Forge into a Roll20 game that uses the <em>Official Savage Worlds</em>
	sheet. The game's owner needs a Roll20 plan with Mod scripts (Pro).
</p>

<section class="card">
	<h2>Once for each game</h2>
	<p>Try it first in a copy of the campaign, not the campaign itself.</p>
	<p>
		If the game has the older script, the one that needed a handout, replace all of it with this
		one. The older one does not understand what the Forge copies now.
	</p>
	<ol>
		<li>In the game's page on Roll20, open Settings, then Mod (API) Scripts.</li>
		<li>Choose New Script, name it <code>apoc-import.js</code>, and paste the script in.</li>
		<li>
			Save, then open the game itself with Launch Game. Scripts start only while someone is in the
			game; until then the log says <q>No existing sandbox found</q>. After that it says
			<q>Forge import is ready</q>.
		</li>
	</ol>
	<button type="button" onclick={copy}>Copy the script</button>
	<span class="muted" role="status">{copied}</span>
	<details>
		<summary>The script</summary>
		<pre>{data.script}</pre>
	</details>
</section>

<section class="card">
	<h2>For each character or group</h2>
	<ol>
		<li>On its page here, choose <strong>Copy for Roll20</strong>.</li>
		<li>In the game, click in the chat box, paste, and press Enter.</li>
		<li>Open each new character's sheet once and look it over.</li>
	</ol>
	<p>
		What you paste is one long command. Roll20 does not show a command to the players, but this one
		holds your GM notes, so try the first one in a game with nobody else in it.
	</p>
	<p>
		If the reply says that only part of the text arrived, or there is no reply, make a handout,
		paste the same text into its Notes, and save. Then type <code>!apoc-import</code> and the handout's
		name in chat, and delete the handout afterward.
	</p>
</section>

<section class="card">
	<h2>Importing again</h2>
	<p>
		A character imported a second time is updated, not duplicated. Traits, Edges, Hindrances,
		powers, weapons and armor become what the Forge has now. Wounds, Fatigue, Bennies, Power Points
		and shots stay as they are in Roll20, and so do rows you added there by hand.
	</p>
	<p>
		The Bio and GM notes are written only the first time. To write them again, paste the text, then
		type a space and <code>--bio</code> at the end before you press Enter.
	</p>
</section>

<section class="card">
	<h2>What to know at the table</h2>
	<ul>
		<li>
			Each weapon already has its off-specialization penalty and any Minimum Strength penalty on its
			attack. A roll from the skill itself does not.
		</li>
		<li>
			Each power has the caster's implant penalty. The −2 or −4 for iron and electron depends on
			where you are, so it is listed under Special Abilities and not applied.
		</li>
		<li>
			A shotgun's +2 with shot, and the fewer dice at Medium and Long Range, are in the weapon's
			notes. The damage button rolls the full 3d6.
		</li>
	</ul>
</section>

<style>
	section {
		margin-bottom: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	button {
		margin-top: 0;
	}
	li {
		margin-bottom: 0.3rem;
	}
	pre {
		max-height: 24rem;
		overflow: auto;
		font-size: 0.8rem;
	}
	details {
		margin-top: 0.75rem;
	}
</style>
