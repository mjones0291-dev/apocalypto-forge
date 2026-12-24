/**
 * Stat blocks as the rules reference prints them: the full veteran entry of Section 16, and the
 * one-paragraph form of Section 24's bestiary. Markdown out; `toText` strips it for plain text.
 *
 * Only what the character document records is rendered. Section 16's hand-written asides
 * ("9 base: …", "not enough to penalize her magic") and its free prose (taglines, Gear, what the quiet years took) are not; the asides that carry a rule
 * come out in one fixed wording instead.
 */
import type { AbilityEntry, CharacterDoc } from './character.ts';
import { torsoLayers, wornPieces } from './armor.ts';
import { burdenText, paceUnder } from './burden.ts';
import { derive, type Derived } from './derive.ts';
import { formatTrait, rankForAdvances, RANK_NAMES, type Trait } from './dice.ts';
import type { Evaluation } from './evaluate.ts';
import type { Rules } from './rules.ts';
import type { State } from './state.ts';

export const ATTRIBUTE_ORDER = ['agility', 'smarts', 'spirit', 'strength', 'vigor'] as const;

/** Pace as it is under the load and the armor: "4 (6 without the burden)". */
export function paceText(pace: number, ev: Evaluation): string {
	const now = paceUnder(pace, ev.burden);
	return now === pace ? `${pace}` : `${now} (${pace} unburdened)`;
}

export type StatLineKey =
	| 'rank'
	| 'attributes'
	| 'skills'
	| 'combat'
	| 'burden'
	| 'hindrances'
	| 'edges'
	| 'abilities'
	| 'powers'
	| 'augmentations'
	| 'gear'
	| 'build';

export interface StatBlock {
	name: string;
	/** Markdown lines in Section 16's order; a line the character has nothing for is left out. */
	lines: { key: StatLineKey; text: string }[];
}

/** "16 (6)" with armor, "4" without (Section 16). */
export function formatToughness(d: Pick<Derived, 'toughness' | 'armor'>): string {
	return d.armor ? `${d.toughness} (${d.armor})` : `${d.toughness}`;
}

/** Armor names that keep their capital in running text. */
const PROPER = new Set(['Kevlar', 'Republic']);

/** An armor name in running text: "a Kevlar vest", "ceramic inserts", "Republic concealable armor". */
function armorPhrase(name: string): string {
	const words = name.split(' ');
	const proper = PROPER.has(words[0]!) || /[A-Z]/.test(name.slice(1));
	const text = proper ? name : name.charAt(0).toLowerCase() + name.slice(1);
	if (/(armor|s)$/i.test(name)) return text;
	return `${/^[aeiou]/i.test(text) ? 'an' : 'a'} ${text}`;
}

/** " in a Kevlar vest": the worn torso armor behind the Toughness line's armor figure. */
export function wornText(doc: CharacterDoc, rules: Rules): string {
	const pieces = wornPieces(doc.worn, rules).map((p) => p.piece);
	const layers = torsoLayers(pieces).map((l) => armorPhrase(l.piece.name));
	return layers.length ? ` in ${layers.join(' and ')}` : '';
}

type Stat = CharacterDoc['overrides'][number]['stat'];

/**
 * The sheet as stated: an override replaces the derived value (an NPC kept as her sheet has it),
 * and `note` says what the rules give, so the stat block never hides the difference.
 */
export function stated(
	doc: CharacterDoc,
	d: Derived,
	rules: Rules
): { d: Derived; note: (stat: Stat) => string } {
	const rulesValue: Record<Stat, number | undefined> = {
		pp: d.arcane?.powerPoints,
		powers: d.arcane?.powersAllowed,
		parry: d.parry,
		toughness: d.toughness,
		pace: d.pace
	};
	const shown: Derived = { ...d, ...(d.arcane ? { arcane: { ...d.arcane } } : {}) };
	const changed = new Set<Stat>();
	// Where the GM sets the number (Black Magic), there is no other to give.
	const free = !!d.arcane && !!rules.get('arcane-background', d.arcane.background)?.gmSets;
	for (const o of doc.overrides) {
		if (rulesValue[o.stat] === undefined || rulesValue[o.stat] === o.value) continue;
		changed.add(o.stat);
		if (o.stat === 'pp') shown.arcane!.powerPoints = o.value;
		else if (o.stat === 'powers') shown.arcane!.powersAllowed = o.value;
		else shown[o.stat] = o.value;
	}
	return {
		d: shown,
		note: (stat) =>
			changed.has(stat) && !(free && (stat === 'pp' || stat === 'powers'))
				? ` (${rulesValue[stat]} by the rules)`
				: ''
	};
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export class Names {
	constructor(private rules: Rules) {}

	/** A chosen trait or background: "shooting" → "Shooting"; free text passes through. */
	choice(id: string): string {
		for (const kind of ['attribute', 'skill', 'arcane-background'] as const)
			if (this.rules.get(kind, id)) return this.rules.name(kind, id);
		return id;
	}

	edge(id: string, choice?: string): string {
		const name = this.rules.name('edge', id);
		return choice ? `${name} (${this.choice(choice)})` : name;
	}

	/** Section 16 sets power names in lower case, but for "Trait": "boost/lower Trait". */
	power(id: string): string {
		return this.rules
			.name('power', id)
			.split(/([ /])/)
			.map((w) => (w === 'Trait' ? w : w.toLowerCase()))
			.join('');
	}
}

/** Repeated names collapse to "New Powers ×2"; the list is sorted by name. */
function collapse(names: string[]): string[] {
	const counts = new Map<string, number>();
	for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
	return [...counts.entries()]
		.sort(([a], [b]) => byText(a, b))
		.map(([n, c]) => (c > 1 ? `${n} ×${c}` : n));
}

export const skillName = (s: { id: string; name?: string }, rules: Rules) =>
	rules.get('skill', s.id) ? rules.name('skill', s.id) : (s.name ?? rules.name('skill', s.id));

function skillText(
	s: { id: string; trait: Trait; specializations: string[]; text?: string; name?: string },
	rules: Rules,
	full: boolean
): string {
	const notes = [
		...(s.text ? [s.text] : []),
		...(full || s.specializations.length ? s.specializations : [])
	];
	const name = skillName(s, rules);
	return `${name}${notes.length ? ` (${notes.join('; ')})` : ''} ${formatTrait(s.trait)}`;
}

export function sortedSkills(d: Derived, rules: Rules) {
	return [...d.skills].sort((a, b) => byText(skillName(a, rules), skillName(b, rules)));
}

function hindranceText(state: State, rules: Rules, always: boolean): string[] {
	return state.hindrances.map((h) => {
		const item = rules.get('hindrance', h.id);
		const name = rules.name('hindrance', h.id);
		const shown = always || (item?.severity === 'minor-or-major' && h.major);
		const parts = [...(shown ? [h.major ? 'Major' : 'Minor'] : []), ...(h.text ? [h.text] : [])];
		return parts.length ? `${name} (${parts.join(': ')})` : name;
	});
}

function edgeNames(state: State, names: Names): string[] {
	return collapse(state.edges.map((e) => names.edge(e.id, e.choice)));
}

export const signed = (n: number) => (n < 0 ? `−${-n}` : `${n}`);

/** "Size 2", "Fear −2", "Weakness (Silver)", or the GM's own: "*Pin:* what it does". */
export function abilityText(a: AbilityEntry, rules: Rules): string {
	if (!('id' in a)) return a.text ? `*${a.name}:* ${a.text.replace(/[.;\s]+$/, '')}` : a.name;
	const item = rules.get('ability', a.id);
	const name = item?.name ?? rules.name('ability', a.id);
	if (item?.takes === 'number') {
		// "Fear" alone is a Fear check with no modifier.
		if (a.value === undefined || (a.value === 0 && a.id === 'fear')) return name;
		return (item.label ?? `${name} {n}`)
			.replace('{+n}', a.value > 0 ? `+${a.value}` : signed(a.value))
			.replace('{n}', signed(a.value));
	}
	if (!a.text) return name;
	return item?.label ? item.label.replace('{text}', () => a.text!) : `${name} (${a.text})`;
}

function abilitiesText(state: State, rules: Rules): string | undefined {
	return state.abilities.length
		? `${state.abilities.map((a) => abilityText(a, rules)).join('; ')}.`
		: undefined;
}

function powersText(
	doc: CharacterDoc,
	d: Derived,
	names: Names,
	rules: Rules,
	note: (stat: Stat) => string
): string | undefined {
	const ab = d.arcane;
	if (!ab) return undefined;
	const notes = doc.powerNotes ?? {};
	const list = [...ab.powers]
		.map((id) => ({ id, name: names.power(id) }))
		.sort((a, b) => byText(a.name, b.name))
		.map((p, i) => {
			const name = i === 0 ? capitalize(p.name) : p.name;
			return `*${name}*${notes[p.id] ? ` (${notes[p.id]})` : ''}`;
		});
	const open = ab.powersAllowed - ab.powers.length;
	if (open > 0)
		list.push(
			`and ${open < WORDS.length ? WORDS[open] : open} ${open === 1 ? 'power' : 'powers'} of the player's choice from the ${rules.name('arcane-background', ab.background)} list`
		);
	const head = `Arcane Background (${rules.name('arcane-background', ab.background)}), ${rules.name('skill', ab.skill)}, **${ab.powerPoints} Power Points**${note('pp')}.`;
	return list.length ? `${head} ${list.join(', ')}.` : head;
}

export function augmentationsText(
	state: State,
	d: Derived,
	rules: Rules,
	names: Names
): string | undefined {
	const augs = state.augmentations;
	if (!augs.length) return undefined;
	const groups = new Map<string, { name: string; strain: number; n: number; type: string }>();
	for (const a of augs) {
		const key = `${a.id}:${a.choice ?? ''}:${a.type}`;
		const item = rules.get('augmentation', a.id);
		const g = groups.get(key) ?? {
			name: `${rules.name('augmentation', a.id)}${a.choice ? `: ${names.choice(a.choice)}` : ''}`,
			strain: 0,
			n: 0,
			type: a.type
		};
		g.strain += item?.strain ?? 0;
		g.n += 1;
		groups.set(key, g);
	}
	const types = new Set(augs.map((a) => a.type));
	const mixed = types.size > 1;
	const items = [...groups.values()].map(
		(g) => `${g.name}${g.n > 1 ? ` ×${g.n}` : ''} (${g.strain} Strain${mixed ? `, ${g.type}` : ''})`
	);
	const kind = mixed ? '' : `; ${augs.length > 1 ? 'all ' : ''}${[...types][0]}`;
	const st = d.strain;
	let text = `${items.join(', ')}${kind}. Strain ${st.total} of a limit of ${st.limit} (maximum ${st.max}).`;
	if (d.implantPenalty && d.arcane)
		text += ` ${d.implantPenalty === -1 ? '−1' : '−2'} on ${rules.name('skill', d.arcane.skill)} rolls at ${st.cyber} cyber Strain (Section 6).`;
	return text;
}

function buildText(ev: Evaluation): string | undefined {
	const b = ev.build;
	if (!b) return undefined;
	const hp = b.hindrancePoints;
	const spent = [
		...(hp.attributes ? [count(hp.attributes, 'attribute step', 'attribute steps')] : []),
		...(hp.edges ? [hp.edges === 1 ? 'an Edge' : `${hp.edges} Edges`] : []),
		...(hp.skills ? [count(hp.skills, 'skill point', 'skill points')] : [])
	];
	const a = b.advances;
	const advances = [
		`${a.attribute} attribute`,
		`${a.edge} Edge`,
		`${a.skill} skill`,
		...(a.hindrance ? [`${a.hindrance} Hindrance`] : [])
	];
	const base = b.creationSkillPoints - hp.skills;
	return `Hindrance points ${hp.total}${spent.length ? ` (${spent.join(', ')})` : ''}; Advances: ${advances.join(', ')}; ${ev.derived.skillPoints} skill points in all, at ${base} from creation.`;
}

export function rankText(doc: CharacterDoc, d: Derived): string {
	const type = doc.wildCard ? 'Wild Card' : 'Extra';
	// A creature has no Rank; what it has learned since its profile is told in Advances.
	if (doc.kind === 'monster')
		return `**${type}**${d.advances ? `, with ${count(d.advances, 'Advance', 'Advances')}` : ''}.`;
	const target = doc.targetAdvances ?? d.advances;
	const open = target - d.advances;
	// As Section 16 prints a veteran whose open Advances nobody has chosen yet: by the Rank it is
	// built to. Any other unfinished character stands at the Rank it has reached.
	const issued = open > 0 && d.advances === doc.setAdvances;
	const span = issued
		? `${target} Advances: ${d.advances} set here, ${open} of the player's choice`
		: open > 0
			? `${d.advances} of ${target} Advances taken`
			: `${d.advances} Advances`;
	const rank = issued ? rankForAdvances(target) : d.rank;
	return `**${RANK_NAMES[rank]}** (${span}). ${type}.`;
}

/** The derived sheet without implants: natural attributes, and skills before implant bonuses. */
function withoutImplants(ev: Evaluation, doc: CharacterDoc, rules: Rules): Derived {
	return derive({ ...ev.state, augmentations: [] }, rules, doc.worn);
}

/** Section 16's full entry. */
export function statBlock(doc: CharacterDoc, ev: Evaluation, rules: Rules): StatBlock {
	const { d, note } = stated(doc, ev.derived, rules);
	const bare = withoutImplants(ev, doc, rules);
	const names = new Names(rules);
	const lines: StatBlock['lines'] = [];
	const add = (key: StatLineKey, label: string | undefined, text: string | undefined) => {
		if (text !== undefined) lines.push({ key, text: label ? `**${label}:** ${text}` : text });
	};

	add('rank', undefined, rankText(doc, d));

	const attrs = ATTRIBUTE_ORDER.map(
		(a) =>
			`${rules.name('attribute', a)} ${formatTrait(bare.attributes[a])}${a === 'smarts' && d.animal ? ' (A)' : ''}`
	);
	const raised = ATTRIBUTE_ORDER.filter(
		(a) => formatTrait(bare.attributes[a]) !== formatTrait(d.attributes[a])
	).map((a) => `${rules.name('attribute', a)} ${formatTrait(d.attributes[a])}`);
	add(
		'attributes',
		'Attributes',
		`${attrs.join(', ')}.${raised.length ? ` (With implants: ${raised.join(', ')}.)` : ''}`
	);

	const before = new Map(bare.skills.map((s) => [s.id, formatTrait(s.trait)]));
	add(
		'skills',
		'Skills',
		`${sortedSkills(d, rules)
			.map((s) => {
				const text = skillText(s, rules, true);
				return before.get(s.id) !== formatTrait(s.trait) ? `${text} (implant)` : text;
			})
			.join(', ')}.`
	);

	const pace =
		d.runningDie.die !== 6 || d.runningDie.bonus
			? `${paceText(d.pace, ev)} (running die ${formatTrait(d.runningDie)})${note('pace')}`
			: `${paceText(d.pace, ev)}${note('pace')}`;
	const parry =
		d.parryWithShield !== undefined
			? `${d.parry}${note('parry')}, ${d.parryWithShield} with shield`
			: `${d.parry}${note('parry')}`;
	add(
		'combat',
		undefined,
		`**Pace** ${pace}; **Parry** ${parry}; **Toughness** ${formatToughness(d)}${wornText(doc, rules)}${note('toughness')}.`
	);

	const burden = burdenText(ev.burden);
	if (burden.length) add('burden', 'Burden', burden.join(' '));

	const hindrances = hindranceText(ev.state, rules, true);
	if (hindrances.length) add('hindrances', 'Hindrances', `${hindrances.join(', ')}.`);
	const edges = edgeNames(ev.state, names);
	if (edges.length) add('edges', 'Edges', `${edges.join(', ')}.`);
	add('abilities', 'Special Abilities', abilitiesText(ev.state, rules));
	add('powers', 'Powers', powersText(doc, d, names, rules, note));
	add('augmentations', 'Augmentations', augmentationsText(ev.state, d, rules, names));
	if (doc.gear.length) add('gear', 'Gear', `${doc.gear.join('; ')}.`);
	add('build', 'Build', buildText(ev));

	return { name: doc.name, lines };
}

export function toMarkdown(block: StatBlock): string {
	return [`### ${block.name}`, ...block.lines.map((l) => l.text)].join('\n\n');
}

/** Section 24's one-paragraph form: "**Raider boss (WC).** d8/d6/d8/d8/d8. Fighting d8, …". */
export function compactStatBlock(doc: CharacterDoc, ev: Evaluation, rules: Rules): string {
	const { d, note } = stated(doc, ev.derived, rules);
	const names = new Names(rules);
	const parts: string[] = [`**${doc.name} (${doc.wildCard ? 'WC' : 'Extra'}).**`];
	parts.push(
		`${ATTRIBUTE_ORDER.map(
			(a) => `${formatTrait(d.attributes[a])}${a === 'smarts' && d.animal ? ' (A)' : ''}`
		).join('/')}.`
	);
	const skills = sortedSkills(d, rules).map((s) => skillText(s, rules, false));
	if (skills.length) parts.push(`${skills.join(', ')}.`);
	const pace =
		d.runningDie.die !== 6 || d.runningDie.bonus
			? `${paceText(d.pace, ev)} (d${d.runningDie.die})${note('pace')}`
			: `${paceText(d.pace, ev)}${note('pace')}`;
	const parry =
		d.parryWithShield !== undefined
			? `${d.parry} (${d.parryWithShield} with shield)${note('parry')}`
			: `${d.parry}${note('parry')}`;
	parts.push(`Pace ${pace}; Parry ${parry}; Toughness ${formatToughness(d)}${note('toughness')}.`);
	const edges = edgeNames(ev.state, names);
	if (edges.length) parts.push(`Edges: ${edges.join(', ')}.`);
	const hindrances = hindranceText(ev.state, rules, false);
	if (hindrances.length) parts.push(`Hindrances: ${hindrances.join(', ')}.`);
	const abilities = abilitiesText(ev.state, rules);
	if (abilities) parts.push(`Abilities: ${abilities}`);
	if (d.arcane) {
		const powers = [...d.arcane.powers]
			.map((p) => `*${names.power(p)}*`)
			.sort((a, b) => byText(a, b));
		parts.push(
			`Powers (${rules.name('skill', d.arcane.skill)}, ${d.arcane.powerPoints} PP${note('pp')}): ${powers.join(', ')}.`
		);
	}
	if (ev.state.augmentations.length) {
		const augs = collapse(
			ev.state.augmentations.map(
				(a) => `${rules.name('augmentation', a.id)}${a.choice ? `: ${names.choice(a.choice)}` : ''}`
			)
		);
		parts.push(`Augmentations: ${augs.join(', ')}.`);
	}
	if (doc.gear.length) parts.push(`Gear: ${doc.gear.join('; ')}.`);
	return parts.join(' ');
}

/** Markdown to plain text: drops the bold and italic marks and the heading hashes. */
export function toText(markdown: string): string {
	return markdown
		.replace(/^#+ /gm, '')
		.replace(/\*\*(.+?)\*\*/g, '$1')
		.replace(/\*(.+?)\*/g, '$1');
}
