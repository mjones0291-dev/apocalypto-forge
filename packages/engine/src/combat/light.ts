/**
 * Illumination (SWADE p. 102) and what sees through it. The fight has one light; the GM may give a
 * single roll another. Of all the ways a character has to see in the dark only the best counts.
 */
import { has, type Arm, type Fighter } from './fighter.ts';
import type { Mod } from './mods.ts';
import { fighterOf, type Combatant, type Fight } from './table.ts';

export const LIGHTS = [
	{ value: 0, name: 'Normal light' },
	{ value: -2, name: 'Dim' },
	{ value: -4, name: 'Dark' },
	{ value: -6, name: 'Pitch Darkness' }
] as const;
export const lightName = (value: number) =>
	LIGHTS.find((l) => l.value === value)?.name ?? `Illumination ${value}`;

/** What the penalty does not say of it. */
export const lightNote = (value: number): string | undefined =>
	value <= -6
		? 'Pitch Darkness: a power that needs sight may not be possible (SWADE p. 102).'
		: value <= -4
			? 'Dark: without night sight, nothing more than 10″ away can be seen (SWADE p. 102).'
			: undefined;

/** Something carried that helps its user see, whatever is being done. */
export interface Sight {
	name: string;
	/** The gear entry its Wear is kept under. */
	key: string;
	/** Goggles take away Dim and Dark; a thermal sight up to 4 points, against the warm. */
	kind: 'goggles' | 'thermal';
}
const GOGGLES = /\bnight[- ]vision goggles\b|\bNVGs?\b/i;
const THERMAL = /\bthermal (?:monocular|imager|spotting scope|sight|binoculars)\b/i;
export function sightIn(entry: string, key: string): Sight | undefined {
	if (GOGGLES.test(entry)) return { name: 'Night-vision goggles', key, kind: 'goggles' };
	const thermal = THERMAL.exec(entry)?.[0].toLowerCase();
	return thermal ? { name: `the ${thermal}`, key, kind: 'thermal' } : undefined;
}

/** Armor with optics of its own: the TALOS display, and the Republic helmet's (Section 8). */
const BUILT_IN = [
	{ armor: /^TALOS\b/, name: 'the TALOS display' },
	{ armor: /^Republic helmet$/, name: "the helmet's optic" }
];

/** Room temperature: thermal sights and Infravision do not find it. The GM may say otherwise. */
export function isCold(f: Fight, c: Combatant): boolean {
	if (c.cold !== undefined) return c.cold;
	const x = f.fighters[`${c.characterId}@${c.version}`];
	return Boolean(x && (['undead', 'construct', 'harrowed'] as const).some((id) => has(x, id)));
}

export const optic = (arm: Arm) => /integral optic/.test(arm.notes ?? '');
const thermalScope = (arm: Arm) => /\bthermal (?:rifle )?(?:scope|sight)\b/i.test(arm.gear ?? '');

/** Darksight on it: 4 points with a success, 6 with a raise (SWADE p. 157). */
const darksight = (c: Combatant) =>
	Math.max(
		0,
		...c.state.conditions
			.filter((x) => /^darksight\b/i.test(x.name))
			.map((x) => (/raise/i.test(x.name) ? 6 : 4))
	);

/** The best it has against this much dark, and what that is. */
function nightSight(
	f: Fight,
	c: Combatant,
	light: number,
	o: { arm?: Arm; at?: Combatant }
): { value: number; name: string } {
	const x: Fighter = fighterOf(f, c);
	const dark = -light;
	const upTo = (n: number) => Math.min(n, dark);
	const dimOrDark = dark <= 4 ? dark : 0;
	const warm = !o.at || !isCold(f, o.at);
	const works = (key: string) =>
		(c.state.wear[key] ?? c.profile.gear.wear.find((w) => w.key === key)?.start ?? 0) < 10 &&
		!c.state.faults[key];
	const ways: [number, string][] = [
		[has(x, 'improved-cat-eyes') ? dark : 0, 'Improved Cat Eyes'],
		[has(x, 'cat-eyes') ? dimOrDark : 0, 'Cat Eyes'],
		[has(x, 'low-light-vision') ? dimOrDark : 0, 'Low Light Vision'],
		[upTo(darksight(c)), 'Darksight'],
		[has(x, 'enhanced-vision') ? upTo(4) : 0, 'Enhanced Vision'],
		...x.worn.flatMap((w): [number, string][] => {
			const own = BUILT_IN.find((b) => b.armor.test(w.name));
			return own && works(w.key) ? [[upTo(4), own.name]] : [];
		}),
		...(x.sights ?? []).flatMap((s): [number, string][] =>
			!works(s.key)
				? []
				: s.kind === 'goggles'
					? [[dimOrDark, s.name]]
					: // A hand-held one is for looking, not for aiming a weapon.
						!o.arm && warm
						? [[upTo(4), s.name]]
						: []
		),
		[o.arm && optic(o.arm) ? upTo(4) : 0, 'its optic'],
		[o.arm && thermalScope(o.arm) && warm ? upTo(4) : 0, 'its thermal scope'],
		[has(x, 'infravision') && warm ? Math.ceil(dark / 2) : 0, 'Infravision']
	];
	const [value, name] = ways.reduce((a, b) => (b[0] > a[0] ? b : a));
	return { value, name };
}

/**
 * What the light takes from a roll, and what gives it back. `on` is whether the roll needs its eyes;
 * where that is for the GM to say, it is offered and left off.
 */
export function lightMods(
	f: Fight,
	c: Combatant,
	light: number,
	o: { arm?: Arm; at?: Combatant; on?: boolean } = {}
): Mod[] {
	if (!light) return [];
	const on = o.on ?? true;
	const eyes = nightSight(f, c, light, o);
	return [
		{ key: 'light', value: light, reason: `Illumination, ${lightName(light)}`, on },
		// It follows the penalty: whoever switches that one, this goes with it.
		...(eyes.value
			? [{ key: 'eyes', value: eyes.value, reason: eyes.name, on: true, needs: 'light' }]
			: [])
	];
}
