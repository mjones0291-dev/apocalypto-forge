<script lang="ts">
	/** The Vigor roll at the end of a hard day (Section 12): to make, to accept, or as it stands. */
	import { resolve } from '$app/paths';
	import type { ShownRoll, whoRolls } from '#lib/server/day-roll.ts';

	interface Props {
		date: string;
		roll?: ShownRoll;
		who: ReturnType<typeof whoRolls>;
		groups: { id: string; name: string }[];
		group: string;
		/** As the weather and the log of the day have it, to begin with. */
		wet: string;
		fought: boolean;
		/** A cold-weather kit counts that day. */
		kit: boolean;
		/** It is too warm for being wet to count. */
		dries: boolean;
	}
	let { date, roll, who, groups, group, wet, fought, kit, dries }: Props = $props();
</script>

{#if roll}
	<p class="muted">
		{roll.terms}.
		{#if roll.accepted}<span class="tag open">Accepted</span>{:else}<span class="tag gm">
				Waiting: nobody has Fatigue from it yet
			</span>{/if}
	</p>
	<ul class="people">
		{#each roll.people as p (p.id)}
			<li>
				<a href={resolve('/characters/[id]', { id: p.id })}>{p.name}</a>:
				<strong>{p.total}</strong>,
				<strong class={{ failed: p.failed }}>
					{p.crit ? 'a Critical Failure' : p.failed ? 'a failure' : 'a success'}
				</strong>
				{#if roll.accepted && p.failed}
					{p.gave
						? p.down
							? '(a level of Fatigue, which Incapacitated them)'
							: '(a level of Fatigue)'
						: '(Incapacitated by Fatigue already)'}
				{/if}
				<br /><span class="muted small">{p.dice}{p.mods ? `; ${p.mods}` : ''}</span>
				{#each p.notes as n (n)}<br /><span class="muted small">{n}</span>{/each}
				{#if !roll.accepted}
					<form method="POST" action="?/reroll" class="again">
						<input type="hidden" name="id" value={p.id} />
						<input
							name="die-{p.id}"
							inputmode="numeric"
							placeholder="Vigor"
							aria-label="{p.name}: what the Vigor die came to"
						/>
						<input
							name="wild-{p.id}"
							inputmode="numeric"
							placeholder="Wild"
							aria-label="{p.name}: what the Wild Die came to"
						/>
						<button class="link" type="submit" aria-label="Roll again for {p.name}">
							Roll again
						</button>
					</form>
				{/if}
			</li>
		{/each}
	</ul>
	{#if !roll.accepted}
		<p class="muted small">
			Empty boxes leave the dice to the app. A Benny spent on a new roll has to be taken off on the
			character's page.
		</p>
	{/if}
	<div class="row">
		{#if !roll.accepted}
			<form method="POST" action="?/accept">
				<button type="submit">Accept: each failure is a level of Fatigue</button>
			</form>
		{/if}
		<form method="POST" action="?/removeRoll">
			<button class="secondary" type="submit">
				{roll.accepted ? 'Delete it and take back its Fatigue' : 'Drop it'}
			</button>
		</form>
	</div>
{:else}
	<p class="muted small">
		For a day of hard travel or heavy labor. Each fails below 4, and a failure is a level of Fatigue
		once you accept the roll.
	</p>
	{#if groups.length}
		<form method="GET" class="row">
			<label for="group">Who rolls</label>
			<select id="group" name="group" value={group}>
				<option value="">Every player character</option>
				{#each groups as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
			</select>
			<button class="secondary" type="submit">Show them</button>
		</form>
	{/if}
	{#if who.length}
		<form method="POST" action="?/roll">
			<div class="row terms">
				<label>
					Wet
					<select name="wet" value={wet}>
						<option value="dry">Dry</option>
						<option value="damp">Damp{dries ? ', no matter in this warmth' : ' (−2)'}</option>
						<option value="soaked">Soaked{dries ? ', no matter in this warmth' : ' (−4)'}</option>
					</select>
				</label>
				<label>
					Food
					<select name="rations">
						<option value="full">Full rations</option>
						<option value="short">Short rations (−2)</option>
						<option value="none">No food at all (−4)</option>
					</select>
				</label>
				<label class="tick">
					<input type="checkbox" name="fought" value="yes" checked={fought} /> The day had a fight (−2)
				</label>
			</div>
			<ul class="people">
				{#each who as w (`${date} ${w.id}`)}
					<li>
						<label class="tick">
							<input type="checkbox" name="who" value={w.id} checked={!w.out} />
							<strong>{w.name}</strong>
							<span class="muted">
								Vigor {w.die}{w.own ? `, ${w.own}` : ''}{w.out ? `, ${w.out}` : ''}
							</span>
						</label>
						<div class="row own">
							{#if kit}<label class="tick">
									<input type="checkbox" name="kit-{w.id}" value="yes" checked /> Cold-weather kit (+2)
								</label>{/if}
							<label>
								Other
								<input name="other-{w.id}" type="number" min="-20" max="20" placeholder="0" />
							</label>
							<label>
								Vigor die
								<input name="die-{w.id}" inputmode="numeric" placeholder="app" />
							</label>
							<label>
								Wild Die
								<input name="wild-{w.id}" inputmode="numeric" placeholder="app" />
							</label>
						</div>
						{#each w.notes as n (n)}<span class="muted small">{n}</span>{/each}
					</li>
				{/each}
			</ul>
			<p class="muted small">
				Wounds and Fatigue are counted. Type dice rolled at the table with their Aces added, or
				leave them to the app.
			</p>
			<button type="submit">Roll</button>
		</form>
	{:else}
		<p>There is nobody here to roll for.</p>
	{/if}
{/if}

<style>
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
		align-items: center;
	}
	.row label {
		margin: 0;
		font-weight: 400;
	}
	.row select,
	.row input:not([type='checkbox']) {
		width: auto;
		max-width: 100%;
	}
	.row button {
		margin: 0;
	}
	.own input:not([type='checkbox']),
	.again input:not([type='hidden']) {
		width: 4.5rem;
		padding: 0.25rem 0.4rem;
	}
	.tick {
		font-weight: 400;
	}
	.people {
		list-style: none;
		padding: 0;
	}
	.people li {
		border-top: 1px solid var(--rule);
		padding: 0.5rem 0;
	}
	.again {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		margin-top: 0.25rem;
	}
	.failed {
		color: var(--accent);
	}
	.small {
		font-size: 0.9rem;
	}
</style>
