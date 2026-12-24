/**
 * What is added to a roll, each with its reason (SWADE pp. 88–109; Sections 4, 7 and 9). The page
 * lists the same modifiers with the same code, and the GM may switch any of them.
 */
import type { AttributeId } from '@sw-char/data';
import { checkCost } from './actions.ts';
import type { Trait } from '../dice.ts';
import { stepTrait } from '../dice.ts';
import { isJoker } from './cards.ts';
import {
	ATTRIBUTES,
	has,
	isAttribute,
	LINKED,
	SKILLS,
	timesOf,
	traitOf,
	type Arm,
	type AutoTrait,
	type Fighter
} from './fighter.ts';
import { isOwed, itemScale, owedAt } from './hands.ts';
import { isMachineGun } from '../weapons.ts';
import { lightMods, optic } from './light.ts';
import type { AttackOptions, Called, CheckAsk, Purpose, Range, Target } from './matter.ts';
import type { z } from 'zod';
import { plusses, type Plus } from './roll.ts';
import { isDistracted, isOut, isVulnerable, painOf, type PlayState } from './state.ts';
import { fighterOf, type Combatant, type Fight } from './table.ts';

/** A modifier that may be switched on or off; `on` is how the app has it. */
export interface Mod extends Plus {
	key: string;
	on: boolean;
	/** It only makes up for this other one, and counts for nothing without it. */
	needs?: string;
}
const mod = (key: string, value: number, reason: string, on = true): Mod[] =>
	value || !on ? [{ key, value, reason, on }] : [];

/** Whether one of these counts, once the GM has switched some over. */
export const counts = (mods: readonly Mod[], m: Mod, flip: readonly string[]): boolean =>
	m.on !== flip.includes(m.key) &&
	(!m.needs || mods.some((x) => x.key === m.needs && counts(mods, x, flip)));

/** Those that count, once the GM has switched some over and added others. */
export function active(mods: readonly Mod[], flip: readonly string[], extra: readonly Plus[]) {
	const on = mods
		.filter((m) => m.value && counts(mods, m, flip))
		.map(({ value, reason }) => ({ value, reason }));
	return [...on, ...extra.filter((e) => e.value)];
}
/** Whether a switch with no number of its own is on. */
export const isOn = (mods: readonly Mod[], key: string, flip: readonly string[]) =>
	(mods.find((m) => m.key === key)?.on ?? false) !== flip.includes(key);

// ---- who stands beside whom ----------------------------------------------------------

/** It has the Joker this round: +2 to every Trait and damage roll (SWADE p. 89). */
export const hasJoker = (f: Fight, c: Combatant): boolean => {
	const card = f.units.find((u) => u.id === c.unit)?.card;
	// An Adrenaline Surge is as good as one (p. 124).
	const surge = c.state.conditions.some((x) => x.name.startsWith('Adrenaline:'));
	return surge || Boolean(card && isJoker(card));
};

/**
 * A leader on its side with this Edge, whom it can follow. Without a map the app cannot tell the
 * Command Range, so any leader still up counts, and the GM may switch the modifier off.
 */
export function leaderOf(f: Fight, c: Combatant, edge: AutoTrait): Combatant | undefined {
	return f.combatants.find((l) => {
		if (l.id === c.id || l.side !== c.side || isOut(l.state, l.profile)) return false;
		if (l.state.incapacitated || l.state.stunned) return false;
		const x = f.fighters[`${l.characterId}@${l.version}`];
		return Boolean(x && has(x, edge) && (!c.profile.wildCard || has(x, 'natural-leader')));
	});
}

// ---- Traits ---------------------------------------------------------------------------

export const traitName = (x: Fighter, id: string): string =>
	isAttribute(id) ? ATTRIBUTES[id] : (x.skills[id]?.name ?? SKILLS[id]?.name ?? id);
export const linkedTo = (id: string): AttributeId | undefined =>
	isAttribute(id) ? id : (SKILLS[id]?.attribute ?? LINKED[id]);

/** An injury to the guts takes an attribute down a die (SWADE p. 95). */
export function attributeNow(x: Fighter, s: PlayState, a: AttributeId): Trait {
	const down = s.injuries.filter((i) => i.name.includes(`${ATTRIBUTES[a]} down a die`)).length;
	return stepTrait(x.attributes[a], -down);
}
/** The die, and −2 when the skill was never learned (SWADE p. 88). */
export function traitDie(x: Fighter, s: PlayState, id: string): { die: Trait; untrained: boolean } {
	if (isAttribute(id)) return { die: attributeNow(x, s, id), untrained: false };
	const own = x.skills[id];
	return own ? { die: own.die, untrained: false } : { die: { die: 4 }, untrained: true };
}

/** What bears on any Trait roll it makes. */
export function selfMods(
	f: Fight,
	c: Combatant,
	trait: string,
	o: { actions?: number; painless?: boolean; ease?: boolean } = {}
): Mod[] {
	const x = fighterOf(f, c);
	const pain = painOf(c.state, c.profile);
	const actions = (o.actions ?? 1) - 1;
	return [
		...mod('wounds', pain.wounds, 'Wounds', !o.painless),
		...mod('fatigue', pain.fatigue, 'Fatigue', !o.ease),
		...(isDistracted(c.state) ? mod('distracted', -2, 'Distracted') : []),
		...(actions > 0 ? mod('multi', -2 * actions, 'Multi-Action') : []),
		...(actions > 0 && has(x, 'additional-action')
			? mod('additional-action', 2, 'Additional Action')
			: []),
		...(hasJoker(f, c) ? mod('joker', 2, 'the Joker') : []),
		...(linkedTo(trait) === 'agility'
			? [
					...mod('burden:armor', x.burden?.armor ?? 0, 'armor too heavy for its Strength'),
					...mod('burden:load', x.burden?.load ?? 0, 'Encumbered')
				]
			: []),
		...(has(x, 'elderly') && ['agility', 'strength', 'vigor'].includes(trait)
			? mod('elderly', -1, 'Elderly')
			: []),
		...(has(x, 'night-terrors') && trait === 'spirit'
			? mod('night-terrors', -1, 'Night Terrors')
			: []),
		...c.boosts.flatMap((b, i) =>
			!b.trait || b.trait === trait ? mod(`boost:${i}`, b.value, b.reason) : []
		)
	];
}

/** Wear on a thing takes from its use (Section 9). */
export const wearPenalty = (wear: number) => (wear >= 8 ? -2 : wear >= 6 ? -1 : 0);
export function wearOf(c: Combatant, key: string | undefined): number {
	if (!key) return 0;
	return c.state.wear[key] ?? c.profile.gear.wear.find((w) => w.key === key)?.start ?? 0;
}

// ---- attacks ------------------------------------------------------------------------------

/** How hard a Size is to hit, or how easy (SWADE p. 106). */
export const scaleOf = (size: number) =>
	size <= -4
		? -6
		: size === -3
			? -4
			: size === -2
				? -2
				: size < 4
					? 0
					: size < 8
						? 2
						: size < 12
							? 4
							: 6;

export const SHOT = /^1[–-]3d6$/;
export const isShot = (arm: Arm, o: AttackOptions) => SHOT.test(arm.damage) && !o.slugs;
const snapfire = (arm: Arm) => /snapfire/i.test(`${arm.notes ?? ''} ${arm.range ?? ''}`);
/** A hand weapon, or anything at all swung or fired at arm's reach. */
export const inMelee = (arm: Arm, o: AttackOptions) => arm.skill === 'fighting' || o.close;

const RANGE: Record<Range, number> = { short: 0, medium: -2, long: -4, extreme: -8 };
const RANGE_NAMES: Record<Range, string> = {
	short: 'Short Range',
	medium: 'Medium Range',
	long: 'Long Range',
	extreme: 'Extreme Range'
};
export const CALLED_SHOTS: Record<Called, { value: number; name: string }> = {
	arm: { value: -2, name: 'arm' },
	leg: { value: -2, name: 'leg' },
	hand: { value: -4, name: 'hand' },
	head: { value: -4, name: 'head' },
	face: { value: -5, name: 'face' },
	vitals: { value: -4, name: 'vitals' },
	weapon: { value: -4, name: 'weapon' }
};
/** What a Called Shot takes from the roll; at a weapon it goes by its size (SWADE p. 99). */
function calledShot(y: Fighter, at: z.infer<typeof Target>) {
	const item = at.called === 'weapon' && y.arms.find((a) => a.gear === at.item);
	if (item) return { value: itemScale(item), name: item.name };
	return at.called ? CALLED_SHOTS[at.called] : undefined;
}

/** Its shield, while it can use it. */
const shieldOf = (x: Fighter, c: Combatant) =>
	x.shield && wearOf(c, x.shield.key) < 10 && !c.state.faults[x.shield.key] ? x.shield : undefined;

/** What a target's Parry comes to against this attack, with its parts. */
export function parryMods(f: Fight, t: Combatant): Mod[] {
	const shield = shieldOf(fighterOf(f, t), t);
	return [
		...(shield ? mod('parry:shield', shield.parry, shield.name) : []),
		...(t.posture.includes('defend') ? mod('parry:defend', 4, 'Defending') : []),
		...(t.state.prone ? mod('parry:prone', -2, 'Prone') : [])
	];
}

/**
 * The target number of an attack: 4, or its Parry when it is fought hand to hand, and what makes
 * it so.
 */
export function targetNumber(
	f: Fight,
	t: Combatant,
	arm: Arm,
	o: AttackOptions,
	at: Pick<z.infer<typeof Target>, 'tn'>,
	flip: readonly string[]
): number {
	if (at.tn) return at.tn;
	if (!inMelee(arm, o)) return 4;
	return Math.max(1, fighterOf(f, t).parry + plusses(active(parryMods(f, t), flip, [])));
}

/** What the attack is like whoever it is aimed at. */
export function attackerMods(f: Fight, c: Combatant, arm: Arm, o: AttackOptions): Mod[] {
	const x = fighterOf(f, c);
	const melee = arm.skill === 'fighting';
	const ranged = !melee;
	const second = o.otherHand && o.actions > 1 ? -2 * (o.actions - 1) : 0;
	const steady = has(x, 'steady-hands');
	const readied = has(x, 'quick-draw');
	const automatic = (o.rof > 1 || o.suppress) && arm.skill === 'shooting';
	const own = [traitOf(x, 'trademark-weapon'), traitOf(x, 'improved-trademark-weapon')];
	const named = (text: string | undefined) => {
		const [a, b] = [arm.name.toLowerCase(), (text ?? '').toLowerCase()];
		return b.length > 1 && (a.includes(b) || b.includes(a));
	};
	const mark = named(own[1]?.text) ? 2 : named(own[0]?.text) ? (own[1] && !own[1].text ? 2 : 1) : 0;
	const fists = arm.key === 'Unarmed|';
	/** On a bipod, a tripod or a vehicle: no Recoil, and no Min Str (SWADE pp. 68, 75). */
	const mounted = Boolean(o.bipod || arm.mountOnly);
	return [
		...selfMods(f, c, arm.skill, { actions: o.free === 'no' ? o.actions : 1 }),
		...arm.penalties.flatMap((p, i) =>
			p.reason === 'Min Str' && mounted ? [] : mod(`arm:${i}`, p.value, p.reason)
		),
		...mod('wear', wearPenalty(wearOf(c, arm.gear)), 'its Wear'),
		...(second && ((melee && has(x, 'two-fisted')) || (ranged && has(x, 'two-gun-kid')))
			? mod('other-hand', -second, melee ? 'Two-Fisted' : 'Two-Gun Kid')
			: []),
		...(o.otherHand && !has(x, 'ambidextrous') ? mod('off-hand', -2, 'Off-Hand') : []),
		// Among the actions declared when there are more than one: a single −2 (Section 7).
		...(o.draw && !readied && o.actions === 1 ? mod('draw', -2, 'drawing the weapon') : []),
		...(o.running ? mod('running', steady ? -1 : -2, 'Running') : []),
		...(o.unstable && ranged && !steady ? mod('unstable', -2, 'Unstable Platform') : []),
		...(automatic
			? mod(
					'recoil',
					-2,
					has(x, 'rock-and-roll') && !o.moved
						? 'Recoil, but for Rock and Roll!'
						: mounted
							? 'Recoil, but for its mount'
							: 'Recoil',
					!(mounted || (has(x, 'rock-and-roll') && !o.moved))
				)
			: []),
		// Only for who moves in the turn they fire; a hand-held machine gun has it too (SWADE p. 75).
		...((o.moved || o.running) && (snapfire(arm) || (isMachineGun(arm.spec, arm.rof) && !mounted))
			? mod('snapfire', -2, 'Snapfire, having moved')
			: []),
		...(o.doubleTap
			? mod('double-tap', o.burst ? 2 : 1, 'Double Tap')
			: o.burst
				? mod('burst', 1, 'Three-Round Burst')
				: []),
		...(isShot(arm, o) ? mod('shot', 2, 'shot') : []),
		...(melee && o.wild ? mod('wild', 2, 'Wild Attack') : []),
		...(melee && o.twoWeapons ? mod('two-weapons', 1, 'two weapons') : []),
		...(melee && c.state.prone ? mod('prone', -2, 'Prone') : []),
		...(o.sweep && !has(x, 'improved-sweep') ? mod('sweep', -2, 'Sweep') : []),
		...(arm.improvised && !has(x, 'improvisational-fighter')
			? mod('improvised', -2, 'improvised weapon')
			: []),
		...(mark ? mod('trademark', mark, 'Trademark Weapon') : []),
		...(fists && has(x, 'martial-warrior')
			? mod('martial', 2, 'Martial Warrior')
			: fists && has(x, 'martial-artist')
				? mod('martial', 1, 'Martial Artist')
				: [])
	];
}

/** What there is about this target. `other` is how many of the attack's foes it is beside. */
export function targetMods(
	f: Fight,
	c: Combatant,
	t: Combatant,
	arm: Arm,
	o: AttackOptions,
	at: z.infer<typeof Target>
): Mod[] {
	const x = fighterOf(f, c);
	const y = fighterOf(f, t);
	const melee = inMelee(arm, o);
	const ranged = !melee;
	const arcane = arm.skill === 'arcane';
	const single = o.rof === 1 && !o.suppress;

	// Prone is Medium cover from a distance, and the best of the cover it has counts (p. 99).
	const shield =
		ranged && y.shield && !t.state.faults[y.shield.key] ? -Math.abs(y.shield.cover) : 0;
	const cover = Math.min(at.cover, shield, ranged && t.state.prone ? -4 : 0);
	const coverName =
		cover === at.cover
			? 'cover'
			: cover === shield
				? y.shield!.name
				: 'Prone, which is cover at a distance';
	const dodge = ranged && !arcane && has(y, 'dodge') && !at.drop ? Math.min(0, -2 - cover) : 0;

	const range = ranged && !arcane ? RANGE[at.range] : 0;
	const far = at.range === 'extreme' && o.scope ? -6 : range;
	const called = calledShot(y, at);
	const scale = scaleOf(y.size) - scaleOf(x.size);
	const speed = o.speed;

	const block = has(y, 'improved-block') ? 2 : has(y, 'block') ? 1 : 0;
	const gang = melee ? Math.max(0, Math.min(4, o.gang) - block - timesOf(y, 'combat-vision')) : 0;
	const bonus = Math.max(at.drop ? 4 : 0, isVulnerable(t.state) ? 2 : 0);
	const unarmed = melee && at.unarmed && !at.drop;

	// Aim, Marksman and a sight each take off part of these penalties (SWADE pp. 43, 98).
	const hinders = -(far + cover + (called?.value ?? 0) + Math.min(0, scale) + speed);
	const steadied = !o.moved && !o.running && single && o.actions === 1 && ranged && !arcane;
	const aimed = ranged && !arcane && o.aim;
	const swat = has(x, 'swat') ? Math.min(4, Math.max(0, -scale)) : 0;
	const guided =
		has(x, 'targeting-system') && ranged && !arcane ? Math.min(2, Math.max(0, hinders - swat)) : 0;
	const left = Math.max(0, hinders - swat - guided);
	const best = (most: number, flat: number, name: string): Mod[] =>
		mod('aim', Math.max(Math.min(most, left), flat), name);
	const aim = aimed
		? best(4 + (o.scope || optic(arm) ? 2 : 0), 2, 'Aim')
		: steadied && has(x, 'marksman')
			? has(x, 'crack-shot')
				? best(4, 2, 'Crack Shot')
				: best(2, 1, 'Marksman')
			: [];
	const near = at.range === 'short' || at.range === 'medium';

	return [
		...mod('range', far, RANGE_NAMES[at.range]),
		...mod('cover', cover, coverName),
		...mod('dodge', dodge, 'Dodge'),
		...(called ? mod('called', called.value, `Called Shot, ${called.name}`) : []),
		...mod('scale', scale, 'Scale'),
		...mod('speed', speed, 'its speed'),
		...lightMods(f, c, o.light ?? f.light, { arm, at: t }),
		...mod('swat', swat, 'Swat'),
		...mod('guided', guided, 'Targeting System'),
		...aim,
		...(ranged && near && !arcane && optic(arm)
			? mod('sight', 1, 'its optic')
			: ranged && near && o.sight
				? mod('sight', 1, 'red dot or laser')
				: []),
		...mod('exposed', bonus, at.drop ? 'The Drop' : 'Vulnerable'),
		...(unarmed ? mod('unarmed', 2, 'Unarmed Defender') : []),
		...mod('gang', gang, 'Gang Up'),
		...(!arcane &&
		has(y, 'combat-acrobat') &&
		!at.drop &&
		!t.state.stunned &&
		!isDistracted(t.state)
			? mod('combat-acrobat', -1, 'Combat Acrobat')
			: []),
		...(arcane ? resistance(y) : [])
	];
}

/** Arcane Resistance: against anything arcane aimed at it, and again off its damage (p. 47). */
export const resistance = (y: Fighter): Mod[] => {
	const n = has(y, 'improved-arcane-resistance') ? 4 : has(y, 'arcane-resistance') ? 2 : 0;
	return mod('resistance', -n, 'Arcane Resistance');
};

/** Rounds an attack takes from the magazine (SWADE pp. 93, 105, 107). */
export const BULLETS = [0, 1, 5, 10, 20, 40, 50];
export function roundsFor(arm: Arm, o: AttackOptions): number {
	if (!arm.gun) return 0;
	const rof = o.rof + (o.rapidFire ? 1 : 0);
	const one = o.barrels ? 2 : (BULLETS[Math.min(rof, 6)] ?? 1);
	if (o.suppress) return one * 3;
	if (o.burst) return o.doubleTap ? 6 : 3;
	return o.doubleTap ? 2 : one;
}

/** How many dice the attack rolls. */
export const diceFor = (arm: Arm, o: AttackOptions): number =>
	arm.skill === 'fighting' ? (o.frenzy ? 2 : 1) : o.suppress ? 1 : o.rof + (o.rapidFire ? 1 : 0);

// ---- every other roll ----------------------------------------------------------------

/** The Trait a purpose calls for, when it is not the GM's to choose. */
export const TRAIT_FOR: Partial<Record<Purpose, string>> = {
	unshake: 'spirit',
	unstun: 'vigor',
	stun: 'vigor',
	bleeding: 'vigor',
	incapacitated: 'vigor',
	regenerate: 'vigor',
	fear: 'spirit',
	grapple: 'athletics',
	crush: 'strength',
	free: 'athletics',
	footing: 'athletics',
	grip: 'strength',
	fumble: 'agility',
	stumble: 'agility',
	heal: 'healing',
	unjam: 'shooting',
	load: 'agility',
	patch: 'repair'
};

type Check = z.infer<typeof CheckAsk>;

/** Its player said that it ran this turn, which hinders every action in it (SWADE p. 105). */
export const runMods = (f: Fight, c: Combatant): Mod[] =>
	c.acts?.move === 'ran'
		? mod('running', has(fighterOf(f, c), 'steady-hands') ? -1 : -2, 'Running')
		: [];

/** What a creature's Fear takes from the roll, or what the GM says it does. */
export function fearOf(f: Fight, ask: Check): number {
	if (ask.fear !== undefined) return ask.fear;
	const foe = ask.to ? f.combatants.find((c) => c.id === ask.to) : undefined;
	return foe ? (traitOf(fighterOf(f, foe), 'fear')?.n ?? 0) : 0;
}

export function checkMods(f: Fight, c: Combatant, ask: Check, trait: string): Mod[] {
	const x = fighterOf(f, c);
	const as = ask.as;
	const doc = has(x, 'autodoc') && as === 'bleeding';
	const out = selfMods(f, c, trait, {
		actions: ask.actions,
		painless: doc || (as === 'bleeding' && has(x, 'hard-to-kill')),
		ease: doc
	});
	if (traitDie(x, c.state, trait).untrained) out.push(...mod('unskilled', -2, 'unskilled'));
	const undead = (['construct', 'undead', 'demon', 'harrowed'] as const).find((id) => has(x, id));

	if (as === 'unshake' || as === 'unstun') {
		if (has(x, 'combat-reflexes')) out.push(...mod('combat-reflexes', 2, 'Combat Reflexes'));
		if (has(x, 'adrenal-surge')) out.push(...mod('adrenal-surge', 2, 'Adrenal Surge'));
	}
	if (as === 'unshake') {
		if (undead) out.push(...mod('nature', 2, traitOf(x, undead)!.name));
		const leader = leaderOf(f, c, 'command');
		if (leader) out.push(...mod('command', 1, `Command (${leader.name})`));
	}
	if (as === 'unstun' && has(x, 'hardened-senses'))
		out.push(...mod('hardened-senses', 4, 'Hardened Senses'));

	if (as === 'fear') {
		const fear = fearOf(f, ask);
		const eased = has(x, 'true-grit')
			? -Math.min(0, fear)
			: has(x, 'grit')
				? Math.min(2, -Math.min(0, fear))
				: 0;
		out.push(
			...mod('fear', fear, 'the fear it causes'),
			...mod('grit', eased, has(x, 'true-grit') ? 'True Grit' : 'Grit'),
			...(has(x, 'brave') ? mod('brave', 2, 'Brave') : []),
			...(has(x, 'yellow') ? mod('yellow', -2, 'Yellow') : []),
			...courage(f, c)
		);
	}
	if (as === 'test' && trait === 'intimidation') {
		if (has(x, 'menacing')) out.push(...mod('menacing', 2, 'Menacing'));
		if (has(x, 'mild-mannered')) out.push(...mod('mild-mannered', -2, 'Mild Mannered'));
	}
	if (as === 'heal') {
		if (has(x, 'healer')) out.push(...mod('healer', 2, 'Healer'));
		if (ask.bare) out.push(...mod('bare', -1, 'no first aid kit'));
	}
	if (as !== 'load' && checkCost(ask)) out.push(...runMods(f, c));
	if (as === 'load') out.push(...mod('running', has(x, 'steady-hands') ? -1 : -2, 'Running'));
	if (as === 'patch') out.push(...mod('hasty', -2, 'a Hasty Repair'));
	if (as === 'grapple' && ask.to) out.push(...grappleScale(f, c, ask.to));
	if (as === 'push') {
		const shield = shieldOf(x, c);
		out.push(
			...(ask.ran ? mod('ran', 2, 'a running start') : []),
			...(shield ? mod('shield', shield.parry, shield.name) : [])
		);
	}
	if (isOwed(as)) {
		const { value = 0 } = c.owes[owedAt(c, as, ask.owed)] ?? {};
		const why =
			as === 'footing'
				? 'pushed hard'
				: as === 'grip'
					? `hit in the ${value === -4 ? 'hand' : 'arm'}`
					: 'the Critical Failure';
		out.push(...mod('owed', value, why));
	}
	const sees = needsEyes(as, trait);
	if (sees !== undefined)
		out.push(
			...lightMods(f, c, ask.light ?? f.light, {
				on: sees,
				at: f.combatants.find((t) => t.id === ask.to)
			})
		);
	// Whatever is done to the Vulnerable is done at +2 (p. 100). Breaking free is left to the GM.
	const foe = ask.to ? f.combatants.find((t) => t.id === ask.to) : undefined;
	if (foe && AGAINST.includes(as) && isVulnerable(foe.state))
		out.push(...mod('exposed', 2, 'Vulnerable', as !== 'free'));
	return out;
}
/** Skills that are no use in the dark. */
const BY_EYE = [
	'notice',
	'shooting',
	'fighting',
	'athletics',
	'thievery',
	'driving',
	'riding',
	'piloting',
	'boating',
	'repair',
	'healing'
];
/**
 * Whether a roll is made by sight, and so in whatever light there is; nothing at all for one the
 * light has no bearing on, such as getting over being Shaken.
 */
function needsEyes(as: Purpose, trait: string): boolean | undefined {
	if (as === 'trait' || as === 'test' || as === 'support') return BY_EYE.includes(trait);
	if (as === 'grapple' || as === 'push' || as === 'heal' || as === 'patch') return true;
	return as === 'unjam' ? false : undefined;
}
const AGAINST: Purpose[] = ['test', 'grapple', 'crush', 'free', 'push'];

/** A Push is Strength against Strength, and either may use Athletics (SWADE p. 104). */
export function pushesWith(x: Fighter, s: PlayState): string {
	const [strong, deft] = [traitDie(x, s, 'strength'), traitDie(x, s, 'athletics')];
	const worth = (t: typeof strong) => t.die.die + 2 * (t.die.bonus ?? 0) - (t.untrained ? 9 : 0);
	return worth(deft) > worth(strong) ? 'athletics' : 'strength';
}

function courage(f: Fight, c: Combatant): Mod[] {
	const ally = f.combatants.find((l) => {
		if (l.id === c.id || l.side !== c.side || isOut(l.state, l.profile)) return false;
		const x = f.fighters[`${l.characterId}@${l.version}`];
		return Boolean(x && has(x, 'aura-of-courage'));
	});
	return ally ? mod('aura', 1, `Aura of Courage (${ally.name})`) : [];
}
/** What Brave and an Aura of Courage take off the Fear Table, and Dread adds. */
export function fearTable(f: Fight, c: Combatant): number {
	const x = fighterOf(f, c);
	return (
		(has(x, 'brave') ? -2 : 0) + (courage(f, c).length ? -1 : 0) + (has(x, 'dread-hc') ? 2 : 0)
	);
}

/** A bigger grappler has the better of it (SWADE p. 101). */
function grappleScale(f: Fight, c: Combatant, to: string): Mod[] {
	const foe = f.combatants.find((t) => t.id === to);
	if (!foe) return [];
	const less = scaleOf(fighterOf(f, c).size) - scaleOf(fighterOf(f, foe).size);
	return less < 0 ? mod('scale', less, 'Scale') : [];
}

/** The Trait an opponent answers with, unless the GM names another. */
export function resistsWith(f: Fight, ask: Check, trait: string): string | undefined {
	if (ask.resist) return ask.resist;
	if (!ask.to) return undefined;
	switch (ask.as) {
		case 'test':
			return linkedTo(trait);
		case 'grapple':
		case 'free':
			return 'athletics';
		case 'crush':
			return 'strength';
		case 'push': {
			const foe = f.combatants.find((c) => c.id === ask.to);
			return foe && pushesWith(fighterOf(f, foe), foe.state);
		}
		default:
			return undefined;
	}
}

export function resistMods(
	f: Fight,
	t: Combatant,
	trait: string,
	against: string,
	as?: Purpose
): Mod[] {
	const x = fighterOf(f, t);
	const out = selfMods(f, t, trait);
	if (traitDie(x, t.state, trait).untrained) out.push(...mod('unskilled', -2, 'unskilled'));
	if ((trait === 'smarts' || trait === 'spirit') && has(x, 'strong-willed'))
		out.push(...mod('strong-willed', 2, 'Strong Willed'));
	if (against === 'intimidation' && has(x, 'yellow')) out.push(...mod('yellow', -2, 'Yellow'));
	const thin = traitOf(x, 'thin-skinned');
	if (against === 'taunt' && thin)
		out.push(...mod('thin-skinned', thin.major ? -4 : -2, 'Thin Skinned'));
	const shield = as === 'push' ? shieldOf(x, t) : undefined;
	if (shield) out.push(...mod('shield', shield.parry, shield.name));
	// A switch in the opponent's list has a name of its own.
	return out.map((m) => ({ ...m, key: `foe:${m.key}` }));
}

/** What helps or hinders a Soak roll. Wounds about to be suffered do not count (SWADE p. 96). */
export function soakMods(f: Fight, c: Combatant, pp: number): Mod[] {
	const x = fighterOf(f, c);
	return [
		...selfMods(f, c, 'vigor'),
		...(has(x, 'iron-jaw') ? mod('iron-jaw', 2, 'Iron Jaw') : []),
		...(has(x, 'doomed') ? mod('doomed', -2, 'Doomed') : []),
		...(has(x, 'holy-unholy-warrior') ? mod('warrior', pp, 'Holy Warrior') : [])
	];
}
