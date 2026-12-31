/**
 * What a character fights with, worked out from the gear list. Gear is free text ("lever-action
 * rifle (40 rounds)"), so a weapon is found by its name or one of its aliases, or read from a
 * profile written out beside it ("crossbow (15/30/60, 2d6, AP 2)"). What is not recognized stays
 * plain gear; nothing here changes the character.
 */
import type { CharacterDoc } from './character.ts';
import { formatTrait, type Trait } from './dice.ts';
import type { Evaluation } from './evaluate.ts';
import type { ItemOf, Rules } from './rules.ts';
import { collectMods } from './state.ts';
import { abilityText } from './statblock.ts';

type Weapon = ItemOf<'weapon'>;
export type AttackSkill = 'shooting' | 'fighting' | 'athletics';

export interface Profile {
	name: string;
	/** Section 4's specialization, as the data writes it; absent where the gear list does not say. */
	spec?: string;
	skill: AttackSkill;
	damage: string;
	range?: string;
	ap?: number | string;
	rof?: string;
	shots?: string;
	minStr?: string;
	weight?: number | string;
	velocity?: 'HV' | 'LV';
	heavyWeapon?: boolean;
	notes?: string;
	caliber?: string;
	/** The gun whose magazine it fires from, where one gun has several lines. */
	gun?: string;
}

export interface WeaponLine extends Profile {
	/** The entry on the gear list, or the ability, that it comes from. */
	from: string;
	/** The skill's die; d4 with −2 among the penalties when it was never learned. */
	die: Trait;
	penalties: { value: number; reason: string }[];
	/** The penalties added up: 0 or less. */
	modifier: number;
	/** Its damage as this character does it, a weak arm's die capped: "Str+d6". */
	capped: string;
	/** Damage with this character's Strength in it: "d8+d6" for a Strength d8 and Str+d6. */
	dice: string;
	/** Too weak for a hand weapon: its Reach and Parry bonuses are lost (SWADE p. 67). */
	weak?: boolean;
	/** A firearm whose loading system the character has not learned (Section 4). */
	foreign?: boolean;
	/** A machine gun, and what is added to its roll on a bipod, a tripod or a vehicle's mount. */
	mounted?: number;
	/** It cannot be fired any other way: its Min Str is "NA" (SWADE p. 75). */
	mountOnly?: boolean;
}

/** Fully automatic Support Weapons, fired from the hip or from a mount (SWADE p. 75). */
export const isMachineGun = (spec: string | undefined, rof: number): boolean =>
	spec === 'shooting/support' && rof > 1;

/** Section 8's advanced equipment: built for the veterans or issued to them, and never bought. */
export const isAdvanced = (w: { name: string }): boolean =>
	/^(?:Republic|M2022|ASR 2022)\b/.test(w.name);

/** "shooting/long-gun/manual" → "Long Gun, Manual", as a skill's specializations are written. */
export function specName(spec: string): string | undefined {
	const [skill, ...rest] = spec.split('/');
	if (skill !== 'shooting' && skill !== 'fighting') return undefined;
	const words: Record<string, string> = {
		support: 'Support Weapons',
		aircraft: 'Aircraft Weapons',
		'axe-club': 'Axe and Club'
	};
	const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
	return rest
		.map((p, i) => {
			if (words[p]) return words[p];
			// "Long Gun", "Short Blade"; but "Muzzle-loading", "Self-loading".
			const loading = skill === 'shooting' && i === 1;
			return loading ? title(p) : p.split('-').map(title).join(' ');
		})
		.join(', ');
}

/**
 * Section 4: −2 off a Fighting specialization; a firearm that shares a row or a column of the
 * Shooting grid with one of the character's is at −2 and any other at −4; Support Weapons, Aircraft
 * Weapons and Bow are −2. A skill with no specialization written down is not penalized: Section 24 leaves them out.
 */
export function offSpecialization(spec: string, own: readonly string[]): number {
	const name = specName(spec);
	if (!name || !own.length || own.includes(name)) return 0;
	const [skill, form, loading] = spec.split('/');
	if (skill !== 'shooting' || !loading) return -2;
	const [formName, loadingName] = specName(`shooting/${form}/${loading}`)!.split(', ');
	const shares = own.some((o) => {
		const [f, l] = o.split(', ');
		return !!l && (f === formName || l === loadingName);
	});
	return shares ? -2 : -4;
}

/** A firearm loaded in no way that is among the character's Shooting specializations. */
export function isForeign(spec: string, own: readonly string[]): boolean {
	const [skill, , loading] = spec.split('/');
	if (skill !== 'shooting' || !loading || !own.length) return false;
	const name = specName(spec)!.split(', ')[1];
	return !own.some((o) => o.split(', ')[1] === name);
}

const flat = (s: string) =>
	s
		.toLowerCase()
		.replace(/[‘’]/g, "'")
		.replace(/[‐‑–—]/g, '-');
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whether a name is a make or model ("Mossberg", "Glock 17") and not a kind of weapon ("Hunting
 * rifle", ".38 revolver"): it has a capital past a listing's first letter, or a number that is not
 * a caliber.
 */
const isModel = (name: string, alias: boolean) =>
	/[A-Z\d]/.test(name.replace(/\.\d+|\d+mm/g, '').slice(alias ? 0 : 1));

const index = new WeakMap<Rules, { name: string; weapon: Weapon; model: boolean }[]>();
/** Every name and alias, longest first, so "Republic AA-12" is not taken for an AA-12. */
function names(rules: Rules) {
	let list = index.get(rules);
	if (!list) {
		list = rules
			.all('weapon')
			.flatMap((weapon) =>
				[weapon.name, ...(weapon.aliases ?? [])].map((n, i) => ({
					name: flat(n),
					weapon,
					model: isModel(n, i > 0)
				}))
			)
			.sort((a, b) => b.name.length - a.name.length);
		index.set(rules, list);
	}
	return list;
}

/** What stands between two weapons, and not between two names for one. */
const BETWEEN = /[,;:/+&()]|(?<![\w-])(?:and|or|with|plus|for|on|under|in)(?![\w-])/;

/**
 * The weapons a piece of text names, in the order it names them. Names that run together are one
 * weapon named twice: the make or model says which ("Mossberg pump shotgun"), or else the last
 * name does ("double-barreled sawed-off").
 */
function find(text: string, rules: Rules): { weapon: Weapon; at: number }[] {
	let rest = flat(text);
	const hits: { weapon: Weapon; at: number; end: number; model: boolean }[] = [];
	for (const { name, weapon, model } of names(rules)) {
		const re = new RegExp(`(?<![\\w-])${escape(name)}(?![\\w-])`, 'g');
		rest = rest.replace(re, (hit, at: number) => {
			hits.push({ weapon, at, end: at + hit.length, model });
			return '\0'.repeat(hit.length);
		});
	}
	hits.sort((a, b) => a.at - b.at);
	const phrases: (typeof hits)[] = [];
	for (const h of hits) {
		const before = phrases.at(-1)?.at(-1);
		if (before && !BETWEEN.test(rest.slice(before.end, h.at))) phrases.at(-1)!.push(h);
		else phrases.push([h]);
	}
	const found: { weapon: Weapon; at: number }[] = [];
	for (const phrase of phrases) {
		const models = phrase.filter((h) => h.model);
		for (const { weapon, at } of models.length ? models : phrase.slice(-1))
			if (!found.some((f) => f.weapon === weapon)) found.push({ weapon, at });
	}
	return found;
}

const skillOf = (spec: string): AttackSkill =>
	spec.startsWith('shooting')
		? 'shooting'
		: spec.startsWith('athletics')
			? 'athletics'
			: 'fighting';

/** The weapons an entry names, each once, mines and smoke among them. */
export const weaponsNamed = (entry: string, rules: Rules): Weapon[] =>
	find(entry, rules).map((f) => f.weapon);

/** A weapon as listed: one profile, or one for each kind of ammunition it takes. */
function profiles(w: Weapon): Profile[] {
	// Nobody attacks with a mine, and smoke does no damage: they are gear.
	if (w.spec === 'none' || w.damage === 'none') return [];
	const base: Profile = {
		name: w.name,
		spec: w.spec,
		skill: skillOf(w.spec),
		damage: w.damage,
		range: w.range,
		ap: w.ap,
		rof: w.rof,
		shots: w.shots,
		minStr: w.minStr,
		weight: w.weight,
		velocity: w.velocity,
		heavyWeapon: w.heavyWeapon,
		notes: w.notes,
		...(w.caliber ? { caliber: w.caliber } : {}),
		...(w.shots ? { gun: w.name } : {})
	};
	if (!w.damage.startsWith('by ')) return [base];
	return (w.modes ?? []).map((m) => ({
		...base,
		name: `${w.name}, ${m.name.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}`,
		damage: m.damage,
		range: m.range ?? base.range,
		ap: m.ap ?? base.ap,
		velocity: m.velocity ?? base.velocity,
		heavyWeapon: m.heavyWeapon ?? base.heavyWeapon
	}));
}

/** The launcher under a rifle's barrel: the Republic's is part of its rifle's listing. */
function launcher(under: Weapon | undefined, rules: Rules): Profile[] {
	const own = under?.modes?.filter((m) => /\bGL\b/.test(m.name));
	if (under && own?.length)
		return own.map((m) => ({
			name: `${under.name}, ${m.name.replace('Underbarrel ', '')}`,
			spec: 'shooting/support',
			skill: 'shooting',
			damage: m.damage,
			range: m.range,
			ap: m.ap,
			rof: '1',
			shots: '1',
			gun: `${under.name} GL`,
			heavyWeapon: m.heavyWeapon ?? /vehicle/i.test(m.name)
		}));
	const gl = rules.get('weapon', under?.id.startsWith('m2022') ? 'm2022-gl' : 'm203');
	return gl ? profiles(gl) : [];
}

const DAMAGE = /(?:Str|\d(?:[–-]\d)?d\d+)(?:[+−-](?:\d*d\d+|\d+))*(?: [SML]BT)?/;

/** A profile written out in the gear list: "(15/30/60, 2d6, AP 2)", "(Str+d8, AP 3; …)". */
function written(inside: string): Partial<Profile> | undefined {
	const [stats = '', ...remarks] = inside.split(';').map((s) => s.trim());
	const out: Partial<Profile> = {};
	const notes: string[] = [];
	for (const part of stats.split(',').map((s) => s.trim())) {
		const m = {
			range: /^\d+\/\d+\/\d+$/.exec(part)?.[0],
			ap: /^AP (\d+)$/.exec(part)?.[1],
			rof: /^RoF (\d+)$/i.exec(part)?.[1],
			shots: /^(\d+) (?:rounds|shots)$/.exec(part)?.[1]
		};
		if (m.range) out.range = m.range;
		else if (m.ap) out.ap = Number(m.ap);
		else if (m.rof) out.rof = m.rof;
		else if (m.shots) out.shots = m.shots;
		else if (new RegExp(`^${DAMAGE.source}$`).test(part)) out.damage = part;
		else notes.push(part);
	}
	if (!out.damage) return undefined;
	for (const r of remarks) {
		if (/^Heavy Weapon$/i.test(r)) out.heavyWeapon = true;
		else notes.push(r);
	}
	if (notes.length) out.notes = notes.join('; ');
	return out;
}

export interface Found {
	/** The weapon in the ruleset, when it is one of the ruleset's. */
	id?: string;
	profile: Profile;
}

/** What one entry of the gear list arms the character with. */
export function weaponsIn(entry: string, rules: Rules): Found[] {
	// What a weapon passes for is not what it is.
	const text = entry.replace(/,? disguised as .*$/i, '');
	const paren = /^(.*?)\s*\(([^)]*)\)/.exec(text);
	if (paren) {
		const [, label = '', inside = ''] = paren;
		const own = written(inside);
		if (own) {
			const like = find(label, rules)[0]?.weapon;
			const base = like && profiles(like)[0];
			const thrown = /^thrown\b/i.test(label);
			const spec = thrown ? 'athletics' : base?.spec;
			return [
				{
					profile: {
						skill: thrown
							? 'athletics'
							: (base?.skill ?? (own.damage!.startsWith('Str') ? 'fighting' : 'shooting')),
						...(spec ? { spec } : {}),
						...(base?.minStr ? { minStr: base.minStr } : {}),
						name: label.charAt(0).toUpperCase() + label.slice(1),
						...own,
						damage: own.damage!
					}
				}
			];
		}
		// "SCAR-17 (the FN FAL's profile)".
		const as = /^the (.+)'s profile$/.exec(flat(inside));
		const like = as && find(as[1]!, rules)[0]?.weapon;
		if (like)
			return [
				...profiles(like).map((p) => ({ id: like.id, profile: { ...p, name: label } })),
				...weaponsIn(text.slice(paren[0].length), rules)
			];
	}
	const found = find(text, rules).map((f) => f.weapon);
	const silver = /^(?:an? )?silver(?:ed)?\b/i.test(text);
	const out: Found[] = found.flatMap((w) =>
		profiles(w).map((p) => ({
			id: w.id,
			profile: silver ? silvered(p) : p
		}))
	);
	if (/\b(?:GL|grenade launcher)\b/.test(text.replace(/\bM203\b/, '')) && found.length)
		out.push(...launcher(found[0], rules).map((profile) => ({ profile })));
	return out;
}

const dieOf = (s: string | undefined) => Number(/d(\d+)/.exec(s ?? '')?.[1] ?? 0);

const silvered = (p: Profile): Profile => ({
	...p,
	notes: ['silver', p.notes].filter(Boolean).join('; ')
});

/** Everything the character attacks with: gear first, then a creature's natural weapons. */
export function weaponLines(doc: CharacterDoc, ev: Evaluation, rules: Rules): WeaponLine[] {
	const d = ev.derived;
	const strength = d.attributes.strength;
	const eases = collectMods(ev.state, rules).stat.minstrstep;

	function line(p: Profile, from: string): WeaponLine {
		const skill = d.skills.find((s) => s.id === p.skill);
		const penalties: WeaponLine['penalties'] = [];
		if (!skill) penalties.push({ value: -2, reason: 'unskilled' });
		else if (p.spec) {
			const off = offSpecialization(p.spec, skill.specializations);
			if (off) penalties.push({ value: off, reason: 'off specialization' });
		}
		// Each die type short is −1 to hit with a gun or bow; a hand weapon's own die is capped at
		// the wielder's Strength die instead (SWADE p. 67).
		const short = Math.max(0, (dieOf(p.minStr) - strength.die) / 2 - eases);
		if (short && p.skill === 'shooting') penalties.push({ value: -short, reason: 'Min Str' });
		const capped = p.damage.replace(
			/^Str\+d(\d+)/,
			(_, n) => `Str+d${Math.min(Number(n), strength.die)}`
		);
		const rates = (p.rof ?? '').replace(/\d+RB/g, '').match(/\d+/g) ?? [];
		const machine = isMachineGun(p.spec, Math.max(0, ...rates.map(Number)));
		const sum = (list: WeaponLine['penalties']) => list.reduce((n, x) => n + x.value, 0);
		const dice = capped.replace(/^Str([^ ]*)/, (_, more: string) => {
			// The Strength die's own +N goes last: d12+2 and Str+d6 is d12+d6+2.
			const n = strength.bonus ?? 0;
			return `d${strength.die}${more}${n ? formatTrait({ die: 4, bonus: n }).slice(2) : ''}`;
		});
		const shot = /^1[–-]3d6$/.test(p.damage)
			? 'with shot, +2 to hit, and 3d6, 2d6 or 1d6 at Short, Medium or Long (SWADE p. 105)'
			: undefined;
		return {
			...p,
			...(shot ? { notes: [p.notes, shot].filter(Boolean).join('; ') } : {}),
			from,
			die: skill?.trait ?? { die: 4 },
			penalties,
			modifier: sum(penalties),
			...(machine ? { mounted: sum(penalties.filter((x) => x.reason !== 'Min Str')) } : {}),
			...(machine && !p.minStr ? { mountOnly: true } : {}),
			...(p.spec && skill && isForeign(p.spec, skill.specializations) ? { foreign: true } : {}),
			capped,
			dice,
			...(short && p.skill === 'fighting' ? { weak: true } : {})
		};
	}

	const carried = doc.gear.flatMap((from) => weaponsIn(from, rules).map((w) => ({ ...w, from })));
	const lines: WeaponLine[] = [];
	const seen = new Set<string>();
	const add = (p: Profile, from: string) => {
		// A silvered knife and a plain one are two lines; two plain ones are one.
		const kind = `${p.name}: ${p.notes ?? ''}`;
		if (seen.has(kind)) return;
		seen.add(kind);
		lines.push(line(p, from));
	};
	for (const { id, profile, from } of carried) {
		add(profile, from);
		// A bayonet goes on any rifle the character has, and is a spear there (Section 4: Pole Arm).
		if (id === 'bayonet' && carried.some((c) => c.profile.spec?.startsWith('shooting/long-gun'))) {
			const fixed = rules.get('weapon', 'bayonet-fixed');
			if (fixed) {
				const p = profiles(fixed)[0]!;
				add(/^silver\b/.test(profile.notes ?? '') ? silvered(p) : p, from);
			}
		}
	}
	for (const a of ev.state.abilities) {
		if (!('id' in a) || !a.text) continue;
		const [damage, ...rest] = a.text.split(', ');
		if (!new RegExp(`^${DAMAGE.source}$`).test(damage!)) continue;
		const name = rules.name('ability', a.id);
		const notes = rest.join(', ');
		add(
			{ name, skill: 'fighting', damage: damage!, ...(notes ? { notes } : {}) },
			abilityText(a, rules)
		);
	}
	return lines;
}
