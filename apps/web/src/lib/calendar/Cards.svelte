<script lang="ts">
	/** What the cards of the weather draw mean in a season, read from the same table as the draw. */
	import { BAND_RULES, CONDITION_RULES, readWeather, SEASONS, type Season } from '@sw-char/engine';

	let { season }: { season: Season } = $props();
	const ROWS = [
		{ value: '2 to 4', card: '3' },
		{ value: '5 to 7', card: '6' },
		{ value: '8 to 10', card: '9' },
		{ value: 'Ace', card: 'A' }
	];
	const SUITS = [
		{ id: 'S', name: 'Spades' },
		{ id: 'H', name: 'Hearts' },
		{ id: 'D', name: 'Diamonds' },
		{ id: 'C', name: 'Clubs' }
	];
	const plus = (n: number) => (n < 0 ? `−${-n}` : n > 0 ? `+${n}` : '0');
	const at = (card: string, suit: string) => {
		const w = readWeather(`${card}${suit}`, season);
		return { band: BAND_RULES[w.band], name: CONDITION_RULES[w.condition].name };
	};
	const joker = $derived(at('R', 'J'));
</script>

<div class="wide">
	<table>
		<caption>{SEASONS[season].name}</caption>
		<thead>
			<tr>
				<th scope="col">Card</th>
				<th scope="col">Cold or warm</th>
				{#each SUITS as s (s.id)}<th scope="col">{s.name}</th>{/each}
			</tr>
		</thead>
		<tbody>
			{#each ROWS as r (r.card)}
				<tr>
					<th scope="row">{r.value}</th>
					<td>
						{at(r.card, 'S').band.name}, {at(r.card, 'S').band.range} ({plus(
							at(r.card, 'S').band.modifier
						)})
					</td>
					{#each SUITS as s (s.id)}<td>{at(r.card, s.id).name}</td>{/each}
				</tr>
			{/each}
			<tr>
				<th scope="row">Face card</th>
				<td>By the suit</td>
				{#each SUITS as s (s.id)}
					<td>{at('K', s.id).name}, {at('K', s.id).band.name.toLowerCase()}</td>
				{/each}
			</tr>
			<tr>
				<th scope="row">Joker</th>
				<td>{joker.band.name}, {joker.band.range} ({plus(joker.band.modifier)})</td>
				<td colspan="4">{joker.name}, for 1d3 days</td>
			</tr>
		</tbody>
	</table>
</div>
<p class="muted small">In brackets: what it adds to or takes from the day's Vigor roll.</p>

<style>
	.wide {
		overflow-x: auto;
		margin: 0.5rem 0 1rem;
	}
	table {
		border-collapse: collapse;
		width: 100%;
		min-width: 38rem;
		font-size: 0.9rem;
	}
	.small {
		font-size: 0.9rem;
		margin: -0.5rem 0 1rem;
	}
	caption {
		text-align: left;
		font-weight: 600;
		padding-bottom: 0.25rem;
	}
	th,
	td {
		border: 1px solid var(--rule);
		padding: 0.3rem 0.5rem;
		text-align: left;
		vertical-align: top;
	}
</style>
