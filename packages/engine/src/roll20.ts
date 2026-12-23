/**
 * The character for Roll20's "Official Savage Worlds" sheet, by Pinnacle: every value under the
 * sheet's own field name. `roll20/apoc-import.js` only writes down what it is given here.
 *
 * The sheet works out Parry, Toughness and Rank itself, from fewer facts than the engine has. What
 * it would miss goes in its modifier fields, so the totals it shows are the engine's.
 */
import type { CharacterDoc } from './character.ts';
import type { ArmorPiece } from './derive.ts';
import type { Trait } from './dice.ts';
import type { Evaluation } from './evaluate.ts';
import type { Rules } from './rules.ts';
import { characterSheet, signedNumber } from './sheet.ts';
import { armorPiece, torsoLayers } from './derive.ts';
import { ATTRIBUTE_ORDER, Names, skillName, sortedSkills, statBlock, stated } from './statblock.ts';
import { collectMods } from './state.ts';
import type { WeaponLine } from './weapons.ts';

type Values = Record<string, string>;

export interface Roll20Row {
	/** The sheet's section, without "repeating_". */
	section: string;
	/** Names the row across imports, so the second one updates it. */
	key: string;
	values: Values;
	/** Set when the row is made and then left alone: what play changes. */
	initial?: Values;
}

export interface Roll20Character {
	/** The character's id in the Forge, which finds it again in Roll20. */
	id: string;
	name: string;
	/** Fields the Forge decides; `name_max` is the maximum of `name`. */
	attributes: Values;
	/** Set once: Wounds, Bennies and the rest belong to play. */
	initial: Values;
	rows: Roll20Row[];
	/** HTML for the journal's Bio, and for its GM notes. */
	bio: string;
	gmnotes: string;
}

/** The skills the sheet has built in; any other is a custom row. */
const BUILT_IN = [
	'academics',
	'athletics',
	'battle',
	'boating',
	'commonknowledge',
	'driving',
	'electronics',
	'faith',
	'fighting',
	'focus',
	'gambling',
	'hacking',
	'healing',
	'intimidation',
	'language',
	'notice',
	'occult',
	'performance',
	'persuasion',
	'piloting',
	'psionics',
	'repair',
	'research',
	'riding',
	'science',
	'shooting',
	'spellcasting',
	'stealth',
	'survival',
	'taunt',
	'thievery',
	'weirdscience'
];
/** The skills the sheet's powers may be rolled with. */
const CASTING = ['faith', 'focus', 'performance', 'psionics', 'spellcasting', 'weirdscience'];

const fieldOf = (skill: string) => skill.replace(/-/g, '');
const num = (n: number | undefined) => `${n ?? 0}`;

/**
 * The dice code the sheet's rolls use, "1d12!+2[trait]", and the "d12+2" it shows. The sheet's own
 * scripts set these when a Trait changes, but not for a Mod script: they call
 * `getTranslationByKey`, which does not work there, and every roll would stay at d4. Weapon damage
 * is the same.
 */
export function diceFields(prefix: string, t: Trait): Values {
	const n = t.bonus ?? 0;
	const bonus = n ? `${n > 0 ? '+' : ''}${n}` : '';
	return {
		[`${prefix}_rank`]: `1d${t.die}!${bonus && `${bonus}[trait]`}`,
		[`${prefix}_display`]: `d${t.die}${bonus}`
	};
}

function damageDice(f: Values): Values {
	const str = f.damageatt === 'strength';
	const dice = f.dmgnumdice === '0' ? [] : [`${f.dmgnumdice}${f.dmgdietype}`];
	const plus = f.dmgbonusnum!;
	const shown = [...(str ? ['Str'] : []), ...dice.map((d) => d.replace('!', ''))].join('+');
	return {
		weapondmg: [...(str ? ['@{strength_rank}'] : []), ...dice, plus].join('+'),
		weapondamage: `${shown}${!shown || plus.startsWith('-') ? '' : '+'}${plus}`,
		highlightdamage: '0'
	};
}
const half = (die: number, bonus: number) => Math.floor(die / 2) + Math.trunc(bonus / 2);

/** The sheet's Parry before its modifier: half of the die and its bonus together, plus 2. */
export function sheetParry(fighting: Trait | undefined): number {
	if (!fighting) return 2;
	const bonus = fighting.die === 12 || (fighting.bonus ?? 0) < 0 ? (fighting.bonus ?? 0) : 0;
	return Math.floor((fighting.die + bonus) / 2) + 2;
}

/** The sheet's Toughness before armor and its modifier. */
export function sheetToughness(vigor: Trait, size: number): number {
	return Math.max(1, half(vigor.die, vigor.bonus ?? 0) + 2 + size);
}

/** 1 head, 2 torso, 3 with arms, 4 with legs, 5 with both, 6 arms, 7 legs, 8 everything. */
function areaOf(covers: string[]): string {
	const has = (c: string) => covers.includes(c);
	if (has('torso')) {
		if (has('arms') && has('legs')) return has('head') ? '8' : '5';
		return has('arms') ? '3' : has('legs') ? '4' : '2';
	}
	return has('arms') ? '6' : has('legs') ? '7' : '1';
}

const dieIn = (s: string | undefined) => /d(\d+)/.exec(s ?? '')?.[1] ?? '0';

/** "Str+d8+2", "4d10+1 MBT", "1–3d6" in the sheet's separate fields; undefined when they lack one. */
export function damageFields(damage: string): { fields: Values; note?: string } | undefined {
	const m =
		/^(Str)?(?:\+?(?:\d[–-])?(\d*)d(\d+))?(?:([+−-])(\d+))?(?: ([SML]BT))?$/.exec(damage) ??
		undefined;
	if (!m || (!m[1] && !m[3])) return undefined;
	const [, str, n, die, sign, plus, template] = m;
	return {
		fields: {
			damageatt: str ? 'strength' : 'na',
			dmgnumdice: die ? n || '1' : '0',
			dmgdietype: `d${die ?? 4}!`,
			dmgbonusnum: plus ? `${sign === '+' ? '' : '-'}${plus}` : '0'
		},
		...(template ? { note: template } : {})
	};
}

function weaponRow(w: WeaponLine): Pick<Roll20Row, 'values' | 'initial'> {
	const damage = damageFields(w.capped);
	const fields = damage?.fields ?? {
		damageatt: 'na',
		dmgnumdice: '0',
		dmgdietype: 'd4!',
		dmgbonusnum: '0'
	};
	// The sheet rolls an unlearned skill at d4−2 of itself.
	const unskilled = w.penalties.some((p) => p.reason === 'unskilled');
	const penalties = w.penalties.filter((p) => p.reason !== 'unskilled');
	const rates = [...(w.rof ?? '').matchAll(/(?<![\w])(\d+)(?!RB|\w)/g)].map((m) => Number(m[1]));
	const rof = Math.max(1, ...rates);
	const notes = [
		w.velocity,
		w.heavyWeapon ? 'Heavy Weapon' : undefined,
		damage ? damage.note : `Damage ${w.damage}`,
		w.rof && !/^\d+$/.test(w.rof) ? `RoF ${w.rof}` : undefined,
		w.minStr ? `Min Str ${w.minStr}` : undefined,
		w.mountOnly ? 'fired only from a mount, with no Recoil' : undefined,
		w.mounted !== undefined && !w.mountOnly
			? `hand-held, also Recoil −2, and Snapfire −2 after moving that turn; on a bipod or tripod the modifier is ${w.mounted}, with no Recoil`
			: undefined,
		w.weak ? 'no Reach or Parry bonus: Min Str' : undefined,
		w.notes,
		w.from.toLowerCase() === w.name.toLowerCase() ? undefined : `listed as ${w.from}`
	];
	return {
		values: {
			weapon: w.name,
			range: w.range ?? (w.skill === 'fighting' ? 'Melee' : ''),
			weaponap: `${w.ap ?? 0}`,
			rof: `${rof}`,
			...(w.shots ? { shots_max: `${parseInt(w.shots, 10) || 0}` } : {}),
			weaponweight: `${typeof w.weight === 'number' ? w.weight : 0}`,
			weaponminstrength: dieIn(w.minStr),
			weaponcarried: 'on',
			weaponskill: unskilled ? 'unskilled' : w.skill,
			// Attack and damage together, or a choice of dice where it can fire more than once.
			weaponbutton: rof > 1 ? '2' : '0',
			weaponAttackBonus: num(penalties.reduce((n, p) => n + p.value, 0)),
			weaponAttackBonusReason: penalties.map((p) => p.reason).join(', '),
			...fields,
			...damageDice(fields),
			weaponnotes: notes.filter(Boolean).join('; '),
			showweaponconfig: '0'
		},
		...(w.shots ? { initial: { shots: `${parseInt(w.shots, 10) || 0}` } } : {})
	};
}

const escapeHtml = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The stat block's **bold** and *italic* as HTML; everything typed by hand is escaped first. */
const html = (md: string) =>
	escapeHtml(md)
		.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
		.replace(/\*([^*]+)\*/g, '<em>$1</em>');
const paragraph = (s: string) => `<p>${s.replace(/\r?\n/g, '<br>')}</p>`;

export function roll20Character(
	id: string,
	doc: CharacterDoc,
	ev: Evaluation,
	rules: Rules
): Roll20Character {
	const { d } = stated(doc, ev.derived, rules);
	const sheet = characterSheet(doc, ev, rules);
	const names = new Names(rules);
	const attributes: Values = { is_npc: doc.wildCard ? '0' : '1' };
	const rows: Roll20Row[] = [];
	const counts = new Map<string, number>();
	/** Two rows of one name ("New Powers", twice) are told apart by their order. */
	const row = (section: string, name: string, values: Values, initial?: Values) => {
		const base = `${section}:${name}`;
		const n = (counts.get(base) ?? 0) + 1;
		counts.set(base, n);
		rows.push({
			section,
			key: n > 1 ? `${name} #${n}` : name,
			values,
			...(initial ? { initial } : {})
		});
	};

	for (const a of ATTRIBUTE_ORDER) {
		attributes[a] = `${d.attributes[a].die}`;
		attributes[`${a}mod`] = num(d.attributes[a].bonus);
		Object.assign(attributes, diceFields(a, d.attributes[a]));
	}
	attributes.animalsmarts = d.animal ? 'on' : '0';
	if (d.animal) attributes.animalsmarts_display = '(A)';

	// Skills. One the character lacks is switched off, or the sheet would keep an earlier import's.
	for (const s of BUILT_IN) attributes[`static${s}`] = '0';
	let specialized = false;
	let custom = false;
	for (const s of sortedSkills(d, rules)) {
		const f = fieldOf(s.id);
		if (BUILT_IN.includes(f) && !s.text) {
			attributes[`static${f}`] = 'on';
			attributes[f] = `${s.trait.die}`;
			attributes[`${f}mod`] = num(s.trait.bonus);
			Object.assign(attributes, diceFields(f, s.trait));
			for (const spec of s.specializations) {
				specialized = true;
				row(`${f}spec`, spec, { [`${f}SpecName`]: spec });
			}
			continue;
		}
		custom = true;
		const more = [...(s.text ? [s.text] : []), ...s.specializations];
		const name = `${skillName(s, rules)}${more.length ? ` (${more.join('; ')})` : ''}`;
		const linked = rules.get('skill', s.id)?.attribute ?? 'smarts';
		row('skills', name, {
			custSkillName: name,
			knowledgeother: `${s.trait.die}`,
			knowledgeothermod: num(s.trait.bonus),
			...diceFields('knowledgeother', s.trait),
			linkedknowledgeotheratt: `${linked === 'agility' ? 'agl' : linked.slice(0, 3)}-u`
		});
	}
	attributes.altRuleSkillSpec = specialized ? 'on' : '0';
	attributes.staticKnowledgeOther = custom ? 'on' : '0';

	// Pace, Parry, Toughness: the sheet's own sums, and the rest as modifiers.
	attributes.pace = num(d.pace);
	attributes.paceMod = '0';
	attributes.runningDie = `1d${d.runningDie.die}`;
	const fighting = d.skills.find((s) => s.id === 'fighting')?.trait;
	attributes.parryMod = num(d.parry - sheetParry(fighting));
	attributes.size = num(d.size);

	let armor = 0;
	const addArmor = (p: ArmorPiece, stack: string, adds: number, minStr?: string) => {
		armor += adds;
		row('armor', p.name, {
			ArmorType: p.name,
			ArmorTypeProtection: num(p.armor),
			AreaProtected: areaOf(p.covers),
			armorWorn: '1',
			ArmorCarried: 'on',
			armorstack: stack,
			armorminstrength: dieIn(minStr),
			showarmorconfig: '0'
		});
	};
	const refs = doc.worn.armor;
	const pieces = refs.map((r) => armorPiece(r, rules)).filter((p) => !!p);
	const layers = torsoLayers(pieces);
	refs.forEach((ref) => {
		const piece = armorPiece(ref, rules);
		if (!piece) return;
		const layer = layers.findIndex((l) => l.piece.name === piece.name);
		addArmor(
			piece,
			layer === 1 ? '.5' : '0',
			layer < 0 ? 0 : layers[layer]!.adds,
			typeof ref === 'string' ? rules.get('armor', ref)?.minStr : undefined
		);
	});
	const natural = collectMods(ev.state, rules).stat.armor;
	if (natural)
		addArmor(
			{ name: 'Natural armor', armor: natural, covers: ['head', 'torso', 'arms', 'legs'] },
			'1',
			natural
		);
	const shield = doc.worn.shield ? armorPiece(doc.worn.shield, rules) : undefined;
	if (shield)
		row('shields', shield.name, {
			ShieldType: shield.name,
			ShieldParry: num(shield.parry),
			shieldWorn: '1',
			showshieldconfig: '0'
		});
	attributes.tufnessMod = num(d.toughness - armor - sheetToughness(d.attributes.vigor, d.size));

	attributes.setadvance = '1';
	attributes.manualAdvance = num(d.advances);
	attributes.wounds_max = num(sheet.wounds);
	attributes.fatigue_max = '2';
	const initial: Values = {
		wounds: '0',
		fatigue: '0',
		bennies: num(sheet.bennies),
		conviction: '0'
	};

	for (const h of ev.state.hindrances) {
		const item = rules.get('hindrance', h.id);
		const name = rules.name('hindrance', h.id);
		row('hindrances', name, {
			hindrance: h.text ? `${name} (${h.text})` : name,
			hindranceType: h.major ? 'Major' : 'Minor',
			hindrancedescription: item?.summary ?? '',
			showHindraceDesc: '0'
		});
	}
	for (const e of ev.state.edges) {
		const name = names.edge(e.id, e.choice);
		row('edges', name, {
			edge: name,
			edgedescription: [
				rules.get('edge', e.id)?.summary,
				e.at.startsWith('Advance') ? `${e.at}.` : undefined,
				e.powers.length ? `Powers: ${e.powers.map((p) => names.power(p)).join(', ')}.` : undefined
			]
				.filter(Boolean)
				.join(' '),
			tookat: e.at.startsWith('Advance') ? 'Advance' : 'Creation',
			showEdgeDesc: '0'
		});
	}

	const ability = (name: string, description: string) =>
		row('specialabilities', name, {
			specialability: name,
			specialabilitydescription: description,
			showSpecAbilityDesc: '0'
		});
	ev.state.abilities.forEach((a, i) => {
		const text = sheet.abilities[i]!.replace(/\*/g, '');
		if ('id' in a) ability(text, rules.get('ability', a.id)?.summary ?? '');
		else ability(a.name, a.text ?? '');
	});
	if (sheet.augmentations) ability('Augmentations', sheet.augmentations);

	if (sheet.arcane && d.arcane) {
		const ab = sheet.arcane;
		const f = fieldOf(d.arcane.skill);
		attributes.numberofabs = '1';
		attributes.ablabel = ab.background;
		attributes.PowerPoints_max = num(ab.powerPoints);
		initial.PowerPoints = num(ab.powerPoints);
		ability(
			'Iron and electron',
			`${ab.places.map((p) => `${p.place}: ${signedNumber(p.modifier - ab.implants)}`).join('. ')}. Within 100 yards of an active military system: a further ${signedNumber(ab.military)}.${ab.implants ? ` Implants: ${signedNumber(ab.implants)}, already on each power.` : ''} (Section 6)`
		);
		for (const p of ab.powers)
			row('spells', p.name, {
				// What the sheet gives a power by itself. Left blank, its damage button would not roll.
				spelldmg: '2d6!+0',
				powerdamage: '2d6+0',
				shighlightdamage: '0',
				power: p.name,
				pp: p.pp,
				powerrange: p.range,
				powerduration: p.duration,
				trappings: p.detail ?? '',
				spellnotes: p.summary ?? '',
				powergroup: 'ab1',
				spellskill: CASTING.includes(f) && d.arcane.skillTrait ? f : 'unskilled',
				spellbutton: '2',
				spellAttackBonus: num(ab.implants),
				spellAttackBonusReason: ab.implants ? 'implants' : '',
				showspellconfig: '0'
			});
	}
	attributes.showSpecAbilities = rows.some((r) => r.section === 'specialabilities') ? '1' : '0';
	if (ev.state.augmentations.length) {
		attributes.showadditionalderived = 'on';
		attributes.derivedFirstName = 'Strain';
		attributes.derivedFirstCurrent = num(d.strain.total);
		attributes.derivedFirstMax = num(d.strain.limit);
	}

	for (const w of sheet.weapons) {
		const { values, initial: atFirst } = weaponRow(w);
		row('weapons', w.name, values, atFirst);
	}
	for (const g of sheet.gear)
		if (!g.weapon) row('gear', g.text, { item: g.text, itemqty: '1', itemcarried: 'on' });

	const block = statBlock(doc, ev, rules);
	return {
		id,
		name: doc.name,
		attributes,
		initial,
		rows,
		bio: [
			...block.lines.map((l) => paragraph(html(l.text))),
			...(doc.background
				? [
						paragraph(
							`<strong>Background:</strong> ${escapeHtml(rules.name('background', doc.background))}`
						)
					]
				: []),
			...(doc.concept ? [paragraph(escapeHtml(doc.concept))] : [])
		].join(''),
		gmnotes: [
			// Players see the Bio once the GM shares the character; the Forge does not show them ties.
			...(doc.ties ? [paragraph(`<strong>Ties:</strong> ${escapeHtml(doc.ties)}`)] : []),
			...(doc.notes ? [paragraph(escapeHtml(doc.notes))] : []),
			...(doc.source ? [paragraph(escapeHtml(`Profile: ${doc.source}`))] : [])
		].join('')
	};
}

export const ROLL20_FORMAT = 1;

/**
 * One chat message that imports the characters: JSON in plain ASCII, deflated, then base64 with "-"
 * and "_", so nothing in it means anything to Roll20's chat or to a handout's HTML. The number is
 * how long the text is, for the script to say so if some went missing. `deflate` is the caller's
 * raw deflate (RFC 1951), since the engine does no I/O and has no library for it.
 */
export function roll20Command(
	characters: Roll20Character[],
	deflate: (bytes: Uint8Array) => Uint8Array
): string {
	const json = JSON.stringify({ format: ROLL20_FORMAT, characters }).replace(
		/[\u007f-\uffff]/g,
		(c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
	);
	const bytes = deflate(new TextEncoder().encode(json));
	let binary = '';
	for (const b of bytes) binary += String.fromCharCode(b);
	const text = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	return `!apoc-import FORGE(${text.length}.${text})FORGE`;
}
