<script lang="ts">
	import { COVERS, LIGHTS, type Paint } from '@sw-char/engine';
	import { PICTURE_TELLS, type Tool } from './draw.ts';

	/** What to paint on a map, and with what. */
	let {
		tool = $bindable(),
		paint = $bindable(),
		pictured = false,
		onall
	}: {
		tool?: Tool;
		paint?: Paint;
		/** The map has a picture. */
		pictured?: boolean;
		/** Paint every square there is. */
		onall: () => void;
	} = $props();

	const WHAT = [
		['wall', 'Wall'],
		['cover', 'Cover'],
		['difficult', 'Difficult Ground'],
		['impassable', 'Impassable'],
		['opaque', 'Blocks sight'],
		['light', 'Light'],
		['height', 'Higher or lower'],
		['hazard', 'Hazard'],
		['note', 'A note of yours'],
		['hidden', 'Hidden from players'],
		['secret', 'Players are not told'],
		['clear', 'Bare ground']
	] as const;
	type What = (typeof WHAT)[number][0];

	let what = $state<What>('wall');
	let off = $state(false);
	let cover = $state(-4);
	let hardness = $state<number | null>(null);
	let light = $state(-4);
	let height = $state(1);
	let hazard = $state('');
	let note = $state('');
	let shape = $state('brush1');

	const whole = (n: number | null) => n !== null && Number.isInteger(n);
	/** Nothing, while something is still to be filled in. */
	const made = $derived.by((): Paint | undefined => {
		if (what === 'clear') return { clear: true };
		if (what === 'wall')
			return off ? { impassable: null, opaque: null } : { impassable: true, opaque: true };
		if (off) return { [what]: null };
		switch (what) {
			case 'cover':
				if (hardness !== null && (!whole(hardness) || hardness < 1 || hardness > 60))
					return undefined;
				return { cover, hardness: hardness ?? null };
			case 'light':
				return { light };
			case 'height':
				if (!whole(height) || Math.abs(height) > 60) return undefined;
				return { height: height || null };
			case 'hazard':
				return hazard.trim() ? { hazard: hazard.trim() } : undefined;
			case 'note':
				return note.trim() ? { note: note.trim() } : undefined;
			default:
				return { [what]: true };
		}
	});
	$effect(() => {
		paint = made;
		tool = made && {
			shape: shape.startsWith('brush') ? 'brush' : (shape as 'box' | 'fill'),
			size: Number(shape.replace('brush', '')) || 1
		};
	});
	const HELP: Partial<Record<What, string>> = {
		hidden: 'Players see a dark square, and nobody who stands on it but player characters.',
		secret: 'What else is on the square stays with you: players see bare ground.',
		light: 'In place of the light of the whole fight.',
		height: 'In inches, against the ground around it. A number below 0 is lower.'
	};
</script>

<div class="tools">
	<label>
		Paint
		<select bind:value={what}>
			{#each WHAT as [k, name] (k)}<option value={k}>{name}</option>{/each}
		</select>
	</label>
	{#if off && what !== 'clear'}
		<!-- Which it was does not matter. -->
	{:else if what === 'cover'}
		<label>
			Level
			<select bind:value={cover}>
				{#each COVERS as c (c.value)}<option value={c.value}>{c.name}, −{-c.value}</option>{/each}
			</select>
		</label>
		<label>
			Hardness
			<input type="number" min="1" max="60" placeholder="none" bind:value={hardness} />
		</label>
	{:else if what === 'light'}
		<label>
			Level
			<select bind:value={light}>
				{#each LIGHTS as l (l.value)}
					<option value={l.value}>{l.name}{l.value ? `, −${-l.value}` : ''}</option>
				{/each}
			</select>
		</label>
	{:else if what === 'height'}
		<label>
			Inches
			<input type="number" min="-60" max="60" bind:value={height} />
		</label>
	{:else if what === 'hazard'}
		<label class="grow">
			What it does
			<input maxlength="120" placeholder="Fire, 2d4 a round" bind:value={hazard} />
		</label>
	{:else if what === 'note'}
		<label class="grow">
			Note
			<input maxlength="300" placeholder="The cellar door" bind:value={note} />
		</label>
	{/if}
	<label>
		With
		<select bind:value={shape}>
			<option value="brush1">a brush, 1 square</option>
			<option value="brush3">a brush, 3 squares</option>
			<option value="brush5">a brush, 5 squares</option>
			<option value="box">a box, drawn corner to corner</option>
			<option value="fill">a fill, up to what differs</option>
		</select>
	</label>
	{#if what !== 'clear'}
		<label class="tick"><input type="checkbox" bind:checked={off} /> Take it off instead</label>
	{/if}
	<button type="button" class="link" disabled={!made} onclick={onall}>On every square</button>
</div>
<p class="muted">
	{made ? 'Drag over the map.' : 'Fill this in first.'}
	{pictured && what === 'secret'
		? 'What else is on the square stays with you.'
		: (HELP[what] ?? 'It is added to what a square has already.')}
</p>
{#if pictured && what === 'secret' && !off}
	<p class="warn" role="note">{PICTURE_TELLS}</p>
{/if}

<style>
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.9rem;
		align-items: center;
	}
	label {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		margin: 0;
		font-weight: 400;
	}
	select {
		width: auto;
		max-width: 100%;
	}
	input[type='number'] {
		width: 5rem;
	}
	.grow {
		white-space: nowrap;
		flex: 1 1 14rem;
	}
	.warn {
		font-weight: 600;
	}
	p {
		margin: 0.4rem 0;
	}
</style>
