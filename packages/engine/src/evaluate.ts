/**
 * Evaluate a character: rebuild its state (replaying a ledger Advance by Advance), derive the
 * sheet, and report every rule it breaks. Citations are to SWADE and the Apocalypto reference.
 */
import { ATTRIBUTE_IDS, type AttributeId, type ItemKind, type RankId } from '@sw-char/data';
import type { Advance, CharacterDoc, EdgeEntry, HindranceEntry, SkillEntry } from './character.ts';
import {
	formatTrait,
	rankForAdvances,
	rankIndex,
	RANK_NAMES,
	RANKS,
	stepsAboveD4,
	type Die
} from './dice.ts';
import { creationBudget, hindranceStates } from './creation.ts';
import { stack, wornPieces } from './armor.ts';
import { burdenOf, burdenText, type Burden } from './burden.ts';
import { coreSkills, derive, paidSpecializations, skillPoints, type Derived } from './derive.ts';
import type { Rules } from './rules.ts';
import {
	arcaneBackground,
	checkRequirement,
	cloneState,
	describeRequirement,
	collectMods,
	type EdgeState,
	type State
} from './state.ts';

/**
 * error: breaks a rule. warning: legal but probably unintended, or a rule break on an NPC.
 * approval: legal only with the GM's agreement (resolved by the document's approvals).
 * info: a note, such as open choices.
 */
export type Severity = 'error' | 'warning' | 'approval' | 'info';

export interface Issue {
	severity: Severity;
	code: string;
	message: string;
	/** The item concerned, as `kind:id`; an approval names it. */
	ref?: string;
	/** Where in the build: "creation", "Advance 7". */
	at?: string;
}

/** How the Hindrance points and Advances were spent: Section 16's Build line. */
export interface BuildSummary {
	hindrancePoints: { total: number; attributes: number; edges: number; skills: number };
	advances: { attribute: number; edge: number; skill: number; hindrance: number };
	creationSkillPoints: number;
	/** Those of them in skills linked to Smarts. */
	creationSmartsPoints: number;
	/** Skill points from creation, Hindrances and Advances: 15 + Hindrance points + 2 per skill Advance. */
	skillPointsSpent: number;
}

export interface Evaluation {
	state: State;
	derived: Derived;
	/** What the character carries and wears against their Strength. */
	burden: Burden;
	build?: BuildSummary;
	issues: Issue[];
	/** No errors and nothing waiting on the GM. */
	ok: boolean;
}

export class Report {
	readonly issues: Issue[] = [];
	add(severity: Severity, code: string, message: string, extra: Partial<Issue> = {}) {
		this.issues.push({ severity, code, message, ...extra });
	}
}

const HINDRANCE_POINTS = { minor: 1, major: 2 } as const;

function blankState(doc: CharacterDoc): State {
	return {
		wildCard: doc.wildCard,
		advances: 0,
		rank: 'novice',
		attributes: { agility: 4, smarts: 4, spirit: 4, strength: 4, vigor: 4 },
		skills: new Map(),
		hindrances: [],
		edges: [],
		augmentations: doc.augmentations,
		abilities: doc.abilities ?? []
	};
}

function addSkills(state: State, skills: SkillEntry[]) {
	for (const s of skills) {
		state.skills.set(s.id, {
			id: s.id,
			die: s.die,
			bonus: s.bonus ?? 0,
			specializations: [...s.specializations],
			...(s.text ? { text: s.text } : {}),
			...(s.name ? { name: s.name } : {})
		});
	}
}

/** "needs Seasoned Rank", or "cannot go with Fleet-Footed" for a condition that rules one out. */
function needs(src: string, rules: Rules): string {
	const text = describeRequirement(src, rules);
	return text.startsWith('not having ')
		? `cannot go with ${text.slice('not having '.length)}`
		: `needs ${text}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export class Checker {
	constructor(
		readonly rules: Rules,
		readonly report: Report
	) {}

	/** An item exists, is not banned, and has GM approval if it needs it. */
	known(kind: ItemKind, id: string, at?: string): boolean {
		const where = at ? { at } : {};
		const item = this.rules.get(kind, id);
		if (item) {
			if (item.access === 'gm')
				this.report.add(
					'approval',
					'gm-access',
					`${item.name} is taken only with the GM's agreement.`,
					{
						ref: `${kind}:${id}`,
						...where
					}
				);
			return true;
		}
		const ban = this.rules.banned(kind, id);
		this.report.add(
			'error',
			ban ? 'banned' : 'unknown',
			ban ? `${ban.name} is not used: ${ban.reason}` : `No ${kind} "${id}" in this ruleset.`,
			{ ref: `${kind}:${id}`, ...where }
		);
		return false;
	}

	requirements(
		kind: ItemKind,
		id: string,
		list: readonly string[],
		state: State,
		rank: RankId,
		at: string
	) {
		const mods = collectMods(state, this.rules);
		const name = this.rules.name(kind, id);
		for (const src of list) {
			const r = checkRequirement(src, state, this.rules, mods, rank);
			if (r === 'unmet')
				this.report.add('error', 'requirement', `${name} ${needs(src, this.rules)}.`, {
					ref: `${kind}:${id}`,
					at
				});
			else if (r === 'gm')
				this.report.add('approval', 'gm-requirement', `${name}: ${src.slice(3).trim()}.`, {
					ref: `${kind}:${id}`,
					at
				});
		}
	}

	/**
	 * Taking an Edge at a given Rank. In a ledger `state` is the character before taking it; on a
	 * sheet (`at` is "sheet") it is the finished character, which already holds the Edge.
	 */
	edge(entry: EdgeEntry, state: State, rank: RankId, at: string, creation: boolean) {
		const { rules, report } = this;
		if (!this.known('edge', entry.id, at)) return;
		const item = rules.get('edge', entry.id)!;
		const ref = `edge:${entry.id}`;
		const sheet = at === 'sheet';
		const held = (pred: (e: EdgeState) => boolean) =>
			state.edges.filter(pred).length - (sheet ? 1 : 0);
		if (item.creationOnly && !creation)
			report.add('error', 'creation-only', `${item.name} can be taken only at creation.`, {
				ref,
				at
			});
		if (!item.repeatable && held((e) => e.id === entry.id) > 0)
			report.add('error', 'duplicate', `${item.name} can be taken only once.`, { ref, at });
		if (entry.choice) {
			const choice = entry.choice;
			const label = rules.name('skill', choice);
			// A repeatable Edge that names a Trait (Professional) is taken once per Trait.
			if (
				item.repeatable &&
				item.takes &&
				held((e) => e.id === entry.id && e.choice === choice) > 0
			)
				report.add('error', 'same-choice', `${item.name} is taken once per ${item.takes}.`, {
					ref,
					at
				});
			// Expert and Master build on the Edge they improve, in the same Trait (SWADE p. 53).
			if (
				item.improves &&
				item.takes &&
				!state.edges.some((e) => e.id === item.improves && e.choice === choice)
			)
				report.add(
					'error',
					'improves',
					`${item.name} (${label}) needs ${rules.name('edge', item.improves)} (${label}).`,
					{ ref, at }
				);
			// Professional: the Trait must be at its maximum die type (SWADE p. 53).
			if (entry.id === 'professional') {
				const die =
					choice in state.attributes
						? state.attributes[choice as keyof State['attributes']]
						: state.skills.get(choice)?.die;
				if (die !== 12)
					report.add('error', 'not-at-maximum', `Professional (${label}) needs ${label} at d12.`, {
						ref,
						at
					});
			}
		}
		if (item.takes && !entry.choice)
			report.add('warning', 'no-choice', `${item.name} names a ${item.takes}; none is given.`, {
				ref,
				at
			});
		// SWADE p. 41: Power Points no more than once per Rank (until Legendary).
		if (
			entry.id === 'power-points' &&
			rank !== 'legendary' &&
			at !== 'sheet' &&
			state.edges.some((e) => e.id === 'power-points' && e.rank === rank)
		)
			report.add('error', 'once-per-rank', `Power Points can be taken once per Rank.`, { ref, at });
		this.requirements('edge', entry.id, item.requirements, state, rank, at);
		// Hindrances that rule this Edge out (Slow with Fleet-Footed), judged when it is taken.
		for (const h of state.hindrances)
			if (rules.get('hindrance', h.id)?.requirements.includes(`!edge:${entry.id}`))
				report.add(
					'error',
					'requirement',
					`${rules.name('hindrance', h.id)} cannot go with ${item.name}.`,
					{ ref, at }
				);

		let abId: string | undefined;
		if (item.takes === 'arcane-background' || item.grants) {
			abId = item.grants ?? entry.choice;
			const backgrounds = state.edges.filter((e) => {
				const x = rules.get('edge', e.id);
				return !!x && (x.takes === 'arcane-background' || !!x.grants);
			}).length;
			if (backgrounds - (sheet ? 1 : 0) > 0)
				report.add('error', 'one-background', `Only one Arcane Background (Section 6).`, {
					ref,
					at
				});
			if (abId && this.known('arcane-background', abId, at)) {
				const ab = rules.get('arcane-background', abId)!;
				this.requirements('arcane-background', abId, ab.requirements, state, rank, at);
			}
		}
		const powers = entry.powers ?? [];
		if (powers.length) {
			const ab = abId ?? arcaneBackground(state, rules);
			const starting = abId ? (rules.get('arcane-background', abId)?.startingPowers ?? 0) : 0;
			const fromEffects = item.effects
				.map((e) => rules.effect(e))
				.reduce((n, e) => n + (e.type === 'stat' && e.stat === 'powers' ? e.value : 0), 0);
			const free = !!abId && !!rules.get('arcane-background', abId)?.gmSets;
			if (!free && powers.length > starting + fromEffects)
				report.add(
					'error',
					'too-many-powers',
					`${item.name} brings ${starting + fromEffects} powers; ${powers.length} are listed.`,
					{ ref, at }
				);
			const probe: State = sheet
				? state
				: { ...state, edges: [...state.edges, { ...edgeState(entry, at, rank) }] };
			for (const p of powers) this.power(p, ab, probe, rank, at);
		}
	}

	/** Learning a power: on the background's list, within Rank, its own requirements met. */
	power(id: string, abId: string | undefined, state: State, rank: RankId, at: string) {
		const { rules, report } = this;
		if (!this.known('power', id, at)) return;
		const p = rules.get('power', id)!;
		const ref = `power:${id}`;
		const ab = abId ? rules.get('arcane-background', abId) : undefined;
		if (!ab)
			report.add('error', 'no-background', `${p.name} needs an Arcane Background.`, { ref, at });
		else if (ab.powerList !== 'any' && !ab.powerList.includes(id)) {
			if (p.access === 'gm')
				report.add('approval', 'off-list', `${p.name} is not on the ${ab.name} list.`, { ref, at });
			else report.add('error', 'off-list', `${p.name} is not on the ${ab.name} list.`, { ref, at });
		} else if (ab.gmPowers && p.access !== 'gm')
			report.add(
				'approval',
				'gm-powers',
				`${p.name}: the GM and a ${ab.name} character's player choose each power together.`,
				{ ref, at }
			);
		if (!ab?.gmSets && rankIndex(p.rank) > rankIndex(rank))
			report.add('error', 'power-rank', `${p.name} is a ${RANK_NAMES[p.rank]} power.`, { ref, at });
		this.requirements('power', id, p.requirements, state, rank, at);
	}

	hindrances(list: HindranceEntry[], at: string): number {
		let points = 0;
		for (const h of list) {
			if (!this.known('hindrance', h.id, at)) continue;
			const item = this.rules.get('hindrance', h.id)!;
			let severity: 'minor' | 'major' = item.severity === 'major' ? 'major' : 'minor';
			if (item.severity === 'minor-or-major') {
				if (h.major === undefined)
					this.report.add('warning', 'severity', `Say whether ${item.name} is Minor or Major.`, {
						ref: `hindrance:${h.id}`,
						at
					});
				severity = h.major ? 'major' : 'minor';
			} else if (h.major !== undefined && h.major !== (item.severity === 'major'))
				this.report.add('error', 'severity', `${item.name} is ${item.severity}.`, {
					ref: `hindrance:${h.id}`,
					at
				});
			points += HINDRANCE_POINTS[severity];
		}
		return points;
	}
}

export function edgeState(e: EdgeEntry, at: string, rank: RankId): EdgeState {
	return {
		id: e.id,
		...(e.choice ? { choice: e.choice } : {}),
		powers: e.powers ?? [],
		at,
		rank
	};
}

/** What the attribute rule needs to remember between Advances. */
export interface Tracker {
	/** The Advance that raised an attribute at each Rank below Legendary, and which one. */
	attributeRanks: Map<RankId, { n: number; attribute: AttributeId }>;
	lastAttribute: number;
}

/** The character as it stands when a step is taken: 0 is creation's Edges, n is Advance n. */
export interface StepState {
	n: number;
	rank: RankId;
	state: State;
	tracker: Tracker;
}

export type Ledger = Extract<CharacterDoc['build'], { mode: 'ledger' }>;

const installedBefore = (doc: CharacterDoc, n: number) =>
	doc.augmentations.filter((a) => a.installed !== undefined && a.installed < n);

/**
 * Take one Advance: check it at its Rank and apply it to the state. The builder's options run
 * this same step, so what it offers and what `evaluate` accepts cannot differ.
 * Returns the skill points used, for a skill Advance.
 */
export function takeAdvance(
	adv: Advance,
	n: number,
	state: State,
	tracker: Tracker,
	check: Checker
): number {
	const { report, rules } = check;
	const rank = rankForAdvances(n);
	const at = `Advance ${n}`;
	if ('edge' in adv) {
		const { edge, ...rest } = adv;
		const entry = { id: edge, ...rest };
		check.edge(entry, state, rank, at, false);
		state.edges.push(edgeState(entry, at, rank));
	} else if ('attribute' in adv) {
		const a = adv.attribute;
		// SWADE p. 55: once per Rank; at Legendary, every other Advance.
		if (rank !== 'legendary') {
			const before = tracker.attributeRanks.get(rank);
			if (before)
				report.add(
					'error',
					'attribute-once-per-rank',
					`Only one attribute raise per Rank: Advance ${before.n} already raised ${cap(before.attribute)} at ${RANK_NAMES[rank]}.`,
					{ at }
				);
			else tracker.attributeRanks.set(rank, { n, attribute: a });
		} else if (tracker.lastAttribute === n - 1 && rankForAdvances(n - 1) === 'legendary')
			report.add(
				'error',
				'attribute-every-other',
				`At Legendary, attributes rise every other Advance, and Advance ${n - 1} raised one.`,
				{ at }
			);
		tracker.lastAttribute = n;
		if (state.attributes[a] === 12)
			report.add('error', 'above-d12', `${cap(a)} is already d12.`, { at });
		else state.attributes[a] = (state.attributes[a] + 2) as Die;
	} else if ('skills' in adv) {
		return skillAdvance(adv.skills, state, rules, check, at);
	} else {
		const h = state.hindrances.find((x) => x.id === adv.hindrance);
		if (!h)
			report.add('error', 'no-hindrance', `No ${adv.hindrance} to buy off.`, {
				ref: `hindrance:${adv.hindrance}`,
				at
			});
		else if (adv.to === 'minor') {
			if (!h.major)
				report.add('error', 'severity', `${rules.name('hindrance', h.id)} is already Minor.`, {
					at
				});
			h.major = false;
		} else {
			if (h.major)
				report.add('approval', 'buy-off-major', `Removing a Major Hindrance takes two Advances.`, {
					ref: `hindrance:${h.id}`,
					at
				});
			state.hindrances = state.hindrances.filter((x) => x !== h);
		}
	}
	return 0;
}

/**
 * Rebuild a ledger character: creation, then each Advance at the Rank it is taken. `onStep`
 * receives a copy of the state each step starts from, the next open Advance included.
 */
export function replay(
	doc: CharacterDoc,
	build: Ledger,
	rules: Rules,
	check: Checker,
	onStep?: (step: StepState) => void
): { state: State; summary: BuildSummary } {
	const { report } = check;
	const c = build.creation;
	const at = 'creation';
	const state = blankState(doc);
	state.attributes = { ...c.attributes };
	state.coreSkill = c.coreSkill;
	addSkills(state, c.skills);
	state.hindrances = hindranceStates(c.hindrances, rules);

	const choices = rules.setting('coreSkillChoice', '').split('|').filter(Boolean);
	if (choices.length && !choices.includes(c.coreSkill))
		report.add(
			'error',
			'core-skill',
			`The fifth core skill is one of ${choices.join(', ')} (Section 4).`,
			{
				at
			}
		);
	for (const id of coreSkills(state, rules)) {
		if (!state.skills.has(id)) addSkills(state, [{ id, die: 4, specializations: [] }]);
	}
	for (const s of state.skills.values()) {
		if (!check.known('skill', s.id, at)) continue;
		const item = rules.get('skill', s.id)!;
		if (new Set(s.specializations).size !== s.specializations.length)
			report.add('error', 'same-specialization', `${item.name} names a specialization twice.`, {
				ref: `skill:${s.id}`,
				at
			});
		if (item.specialized && s.specializations.length === 0)
			report.add('warning', 'specialization', `${item.name} names no specialization (Section 4).`, {
				ref: `skill:${s.id}`,
				at
			});
	}

	// Hindrance points (SWADE p. 22): up to 4; 2 buy an attribute step or an Edge, 1 a skill point.
	const hpTotal = check.hindrances(c.hindrances, at);
	const hpMax = rules.setting('maxHindrancePoints', 4);
	const hp = c.hindrancePoints;
	const hpSpent = 2 * hp.attributes + 2 * hp.edges + hp.skills;
	if (hpSpent > Math.min(hpTotal, hpMax))
		report.add(
			'error',
			'hindrance-points',
			`${hpSpent} Hindrance points spent; the Hindrances give ${Math.min(hpTotal, hpMax)}.`,
			{ at }
		);

	const budget = creationBudget(c, rules);
	for (const h of state.hindrances)
		for (const id of (h.major && rules.get('hindrance', h.id)?.majorIncludes) || [])
			if (state.hindrances.some((x) => x.id === id))
				report.add(
					'error',
					'included-hindrance',
					`${rules.name('hindrance', h.id)} (Major) already brings ${rules.name('hindrance', id)}.`,
					{ ref: `hindrance:${id}`, at }
				);

	const steps = ATTRIBUTE_IDS.reduce((n, a) => n + stepsAboveD4(c.attributes[a]), 0);
	const allowedSteps = budget.attributes;
	if (steps !== allowedSteps)
		report.add(
			steps > allowedSteps ? 'error' : 'warning',
			'attribute-points',
			`Creation attributes use ${steps} points of ${allowedSteps}.`,
			{ at }
		);

	const creationSkillPoints = skillPoints(state, rules, c.attributes);
	const creationSmartsPoints = skillPoints(state, rules, c.attributes, 'smarts');
	const allowedPoints = budget.skills + budget.smartsSkills;
	const elsewhere = creationSkillPoints - creationSmartsPoints;
	if (creationSkillPoints !== allowedPoints)
		report.add(
			creationSkillPoints > allowedPoints ? 'error' : 'warning',
			'skill-points',
			`Creation skills use ${creationSkillPoints} points of ${allowedPoints}.`,
			{ at }
		);
	if (creationSkillPoints <= allowedPoints && elsewhere > budget.skills)
		report.add(
			'error',
			'skill-points',
			`${elsewhere} points are in skills not linked to Smarts, which may have ${budget.skills}: ${budget.smartsSkills} from ${budget.because.smartsSkills.join(' and ')} are for Smarts skills.`,
			{ at }
		);

	const allowedEdges = budget.edges;
	if (c.edges.length !== allowedEdges)
		report.add(
			c.edges.length > allowedEdges ? 'error' : 'warning',
			'creation-edges',
			`${c.edges.length} Edges at creation; the free human Edge${budget.because.edges.map((x) => `, ${x}`).join('')} and Hindrance points allow ${allowedEdges}.`,
			{ at }
		);
	// Implants count toward requirements only from when they went in.
	for (const a of doc.augmentations)
		if (a.installed !== undefined && a.installed > build.advances.length)
			report.add(
				'error',
				'installed',
				`${rules.name('augmentation', a.id)} is installed after Advance ${a.installed}, past the last.`,
				{ ref: `augmentation:${a.id}` }
			);
	state.augmentations = installedBefore(doc, 1);
	for (const e of c.edges) {
		check.edge(e, state, 'novice', at, true);
		state.edges.push(edgeState(e, at, 'novice'));
	}

	const summary: BuildSummary = {
		hindrancePoints: { total: Math.min(hpTotal, hpMax), ...hp },
		advances: { attribute: 0, edge: 0, skill: 0, hindrance: 0 },
		creationSkillPoints,
		creationSmartsPoints,
		skillPointsSpent: allowedPoints
	};

	const tracker: Tracker = { attributeRanks: new Map(), lastAttribute: -1 };
	const step = (n: number, rank: RankId) =>
		onStep?.({
			n,
			rank,
			state: cloneState(state),
			tracker: { ...tracker, attributeRanks: new Map(tracker.attributeRanks) }
		});
	step(0, 'novice');
	const enter = (n: number) => {
		state.rank = rankForAdvances(n);
		state.augmentations = installedBefore(doc, n);
		step(n, state.rank);
	};
	build.advances.forEach((adv, i) => {
		const n = i + 1;
		state.advances = n;
		enter(n);
		if ('edge' in adv) summary.advances.edge++;
		else if ('attribute' in adv) summary.advances.attribute++;
		else if ('skills' in adv) {
			summary.advances.skill++;
			summary.skillPointsSpent += 2;
		} else summary.advances.hindrance++;
		takeAdvance(adv, n, state, tracker, check);
	});
	if (onStep) {
		const reached = state.rank;
		enter(build.advances.length + 1);
		state.rank = reached;
	}

	state.augmentations = doc.augmentations;
	return { state, summary };
}

/** One skill Advance: one raise at or above the linked attribute, or two below (SWADE p. 55). */
function skillAdvance(
	raises: (string | { id: string; specialization?: string; text?: string })[],
	state: State,
	rules: Rules,
	check: Checker,
	at: string
): number {
	const { report } = check;
	const ids = raises.map((r) => (typeof r === 'string' ? r : r.id));
	// Two further specializations of one skill are a legal Advance (Section 4).
	const specs = raises.every(
		(r) => typeof r !== 'string' && r.specialization !== undefined && state.skills.has(r.id)
	);
	if (new Set(ids).size !== ids.length && !specs)
		report.add('error', 'same-skill-twice', `A skill Advance raises two different skills.`, { at });
	let points = 0;
	for (const r of raises) {
		const id = typeof r === 'string' ? r : r.id;
		if (!check.known('skill', id, at)) continue;
		const item = rules.get('skill', id)!;
		const s = state.skills.get(id);
		const attribute = state.attributes[item.attribute];
		const spec = typeof r === 'string' ? undefined : r.specialization;
		if (spec !== undefined && !spec.trim())
			report.add('error', 'specialization', `Name the ${item.name} specialization.`, {
				ref: `skill:${id}`,
				at
			});
		else if (spec === undefined && !s && item.specialized)
			report.add('warning', 'specialization', `${item.name} names no specialization (Section 4).`, {
				ref: `skill:${id}`,
				at
			});
		if (spec !== undefined && s) {
			if (s.specializations.includes(spec))
				report.add('error', 'same-specialization', `${item.name} already has ${spec}.`, {
					ref: `skill:${id}`,
					at
				});
			// A further specialization is a point.
			const before = paidSpecializations(s.specializations.length);
			s.specializations.push(spec);
			points += paidSpecializations(s.specializations.length) - before;
			continue;
		}
		if (!s) {
			points += 1;
			const text = typeof r === 'string' ? undefined : r.text;
			addSkills(state, [
				{ id, die: 4, specializations: spec ? [spec] : [], ...(text ? { text } : {}) }
			]);
			continue;
		}
		if (s.die === 12) {
			report.add('error', 'above-d12', `${item.name} is already d12.`, { ref: `skill:${id}`, at });
			continue;
		}
		points += s.die < attribute ? 1 : 2;
		s.die = (s.die + 2) as Die;
	}
	if (points > 2)
		report.add(
			'error',
			'skill-advance',
			`A skill Advance is worth two lower raises or one higher; this spends ${points}.`,
			{
				at
			}
		);
	else if (points < 2)
		report.add('warning', 'skill-advance', `This skill Advance uses ${points} of its 2 points.`, {
			at
		});
	return points;
}

export function sheetState(
	doc: CharacterDoc,
	build: Extract<CharacterDoc['build'], { mode: 'sheet' }>,
	rules: Rules
): State {
	const state = blankState(doc);
	state.advances = build.advances;
	state.rank = rankForAdvances(build.advances);
	state.attributes = { ...build.attributes };
	if (build.attributeBonus) state.attributeBonus = build.attributeBonus;
	if (build.animal) state.animal = true;
	if (build.pace !== undefined) state.pace = build.pace;
	if (build.runningDie) state.runningDie = build.runningDie;
	if (build.coreSkill) state.coreSkill = build.coreSkill;
	addSkills(state, build.skills);
	state.hindrances = hindranceStates(build.hindrances, rules);
	// A sheet has no order: count Power Points as taken one per Rank first (SWADE p. 47).
	let pp = 0;
	state.edges = build.edges.map((e) =>
		edgeState(
			e,
			'sheet',
			e.id === 'power-points' ? RANKS[Math.min(pp++, rankIndex(state.rank))]! : state.rank
		)
	);
	return state;
}

const STAT_NAMES = {
	pp: 'Power Points',
	powers: 'Powers',
	parry: 'Parry',
	toughness: 'Toughness',
	pace: 'Pace'
} as const;

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Checks on the finished character, whichever way it was built. */
function finalChecks(
	doc: CharacterDoc,
	state: State,
	derived: Derived,
	rules: Rules,
	check: Checker,
	sheet: boolean
) {
	const { report } = check;
	if (sheet) {
		check.hindrances(
			state.hindrances.map((h) => ({ id: h.id, major: h.major })),
			'sheet'
		);
		// A sheet records no order, so every Edge is checked against the finished character.
		for (const e of state.edges) {
			check.edge(
				{
					id: e.id,
					...(e.choice ? { choice: e.choice } : {}),
					...(e.powers.length ? { powers: e.powers } : {})
				},
				state,
				state.rank,
				'sheet',
				true
			);
		}
		for (const s of state.skills.values())
			if (!s.name || doc.kind !== 'monster') check.known('skill', s.id, 'sheet');
	}
	for (const a of state.abilities) {
		if (!('id' in a) || !check.known('ability', a.id)) continue;
		const item = rules.get('ability', a.id)!;
		// Fear with no number is a plain Fear check; the rest mean nothing without theirs.
		if (item.takes === 'number' && a.value === undefined && a.id !== 'fear')
			report.add('warning', 'no-value', `${item.name} needs its number.`, {
				ref: `ability:${a.id}`
			});
	}
	if (doc.kind === 'pc' && state.abilities.length)
		report.add('error', 'pc-abilities', 'A player character has no monstrous abilities.');

	// What a Hindrance needs (an Arcane Background), judged on the finished character. The Edges it
	// rules out are checked where they are taken.
	for (const h of state.hindrances) {
		const item = rules.get('hindrance', h.id);
		if (item)
			check.requirements(
				'hindrance',
				h.id,
				item.requirements.filter((r) => !r.startsWith('!edge:')),
				state,
				state.rank,
				sheet ? 'sheet' : 'creation'
			);
	}

	// Nothing above d12 but by Professional, Expert or an implant (Section 16). Those apply their
	// own step, so a stated +N on a sheet is never backed: enter d12 and the Edge instead.
	for (const s of state.skills.values()) {
		if (!s.bonus) continue;
		report.add(
			'error',
			'above-d12',
			`${rules.name('skill', s.id)} ${formatTrait({ die: s.die, bonus: s.bonus })}: nothing raises it past d12 (Professional, Expert or an implant).`,
			{ ref: `skill:${s.id}` }
		);
	}

	for (const a of ATTRIBUTE_IDS) {
		if (!state.attributeBonus?.[a]) continue;
		const natural = formatTrait({ die: state.attributes[a], bonus: state.attributeBonus[a] });
		report.add(
			'error',
			'above-d12',
			`${rules.name('attribute', a)} ${natural}: nothing raises it past d12 (Professional, Expert or an implant).`,
			{ ref: `attribute:${a}` }
		);
	}
	if (state.pace !== undefined || state.runningDie || state.animal)
		report.add(
			'error',
			'creature-only',
			'Only a creature has its own Pace, running die or animal Smarts.'
		);

	const ab = derived.arcane;
	const background = ab && rules.get('arcane-background', ab.background);
	if (ab) {
		const item = background;
		for (const p of item?.requiredPowers ?? [])
			if (!ab.powers.includes(p))
				report.add(
					'error',
					'required-power',
					`${item!.name} must know ${rules.name('power', p)}.`,
					{
						ref: `power:${p}`
					}
				);
		if (ab.powers.length > ab.powersAllowed)
			report.add(
				'error',
				'too-many-powers',
				`${ab.powers.length} powers known; ${ab.powersAllowed} allowed.`
			);
		else if (ab.powers.length < ab.powersAllowed)
			report.add(
				'info',
				'open-powers',
				`${plural(ab.powersAllowed - ab.powers.length, 'power choice')} open.`
			);
	}

	const counts = new Map<string, number>();
	for (const a of state.augmentations) {
		if (!check.known('augmentation', a.id)) continue;
		const item = rules.get('augmentation', a.id)!;
		const key = `${a.id}:${a.choice ?? ''}`;
		counts.set(key, (counts.get(key) ?? 0) + 1);
		if (counts.get(key)! > item.maxRanks)
			report.add('error', 'max-ranks', `${item.name} can be installed ${item.maxRanks} times.`, {
				ref: `augmentation:${a.id}`
			});
		if (item.takes && !a.choice)
			report.add('error', 'no-choice', `${item.name} needs a ${item.takes}.`, {
				ref: `augmentation:${a.id}`
			});
	}
	const st = derived.strain;
	if (st.total > st.max)
		report.add(
			'error',
			'strain',
			`Strain ${st.total} is past the absolute maximum of ${st.max} (SFC p. 111).`
		);
	else if (st.total > st.limit)
		report.add(
			'warning',
			'strain',
			`Strain ${st.total} is past the Strain Limit of ${st.limit}: each implant past it brings a Cyberware Side Effect (SFC p. 111).`
		);

	for (const r of doc.worn.armor) {
		if (typeof r === 'string') check.known('armor', r);
		// A piece no book lists has only the player's word for its value. The reference names the
		// value too, so an approval covers the piece as the GM saw it.
		else if (doc.kind === 'pc')
			report.add(
				'approval',
				'custom-armor',
				`${r.name} (+${r.armor} ${r.covers.join(', ')}) is not on the armor lists; the GM must agree to it.`,
				{
					ref:
						`armor:${r.name}+${r.armor}:${[...r.covers].sort().join(',')}` +
						(r.minStr ? `:${r.minStr}` : '') +
						(r.weight === undefined ? '' : `:${r.weight}lb`)
				}
			);
	}
	if (doc.worn.shield) check.known('armor', doc.worn.shield);

	const value: Record<CharacterDoc['overrides'][number]['stat'], number | undefined> = {
		pp: derived.arcane?.powerPoints,
		powers: derived.arcane?.powersAllowed,
		parry: derived.parry,
		toughness: derived.toughness,
		pace: derived.pace
	};
	for (const o of doc.overrides) {
		const rule = value[o.stat];
		// Black Magic has as many Power Points as the GM says (DLWW p. 83).
		if (background?.gmSets && (o.stat === 'pp' || o.stat === 'powers')) continue;
		if (rule !== o.value)
			report.add(
				'error',
				'override',
				`${STAT_NAMES[o.stat]} ${o.value} where the rules give ${rule ?? 'none'}: ${o.reason}`,
				{
					ref: `stat:${o.stat}`
				}
			);
	}

	if (doc.targetAdvances !== undefined && state.advances < doc.targetAdvances)
		report.add(
			'info',
			'open-advances',
			`${plural(doc.targetAdvances - state.advances, 'Advance')} open.`
		);
	if (doc.targetAdvances !== undefined && state.advances > doc.targetAdvances)
		report.add(
			'error',
			'too-many-advances',
			`${state.advances} Advances taken; this character has ${doc.targetAdvances}.`
		);
	if (doc.background) check.known('background', doc.background);
}

export function evaluate(doc: CharacterDoc, rules: Rules): Evaluation {
	const report = new Report();
	const check = new Checker(rules, report);
	let state: State;
	let build: BuildSummary | undefined;
	if (doc.build.mode === 'ledger') {
		({ state, summary: build } = replay(doc, doc.build, rules, check));
	} else {
		state = sheetState(doc, doc.build, rules);
		if (doc.kind === 'pc')
			report.add(
				'error',
				'pc-sheet',
				`A player character is built from creation and Advances, not a sheet.`
			);
	}
	const derived = derive(state, rules, doc.worn);
	finalChecks(doc, state, derived, rules, check, doc.build.mode === 'sheet');
	const burden = burdenOf(doc, derived, collectMods(state, rules), rules);
	for (const text of burdenText(burden)) report.add('info', 'burden', text);
	layerChecks(doc, rules, report);

	const approved = new Map(doc.approvals.map((a) => [a.ref, a.reason]));
	const issues = judge(dedupe(report.issues), doc.kind).map((i): Issue => {
		if (i.severity === 'approval' && i.ref && approved.has(i.ref))
			return { ...i, severity: 'info', message: `${i.message} Approved: ${approved.get(i.ref)}` };
		return i;
	});
	return {
		state,
		derived,
		burden,
		...(build ? { build } : {}),
		issues,
		ok: !issues.some((i) => i.severity === 'error' || i.severity === 'approval')
	};
}

/** Two layers count at one place, one of each kind (SWADE p. 65). */
function layerChecks(doc: CharacterDoc, rules: Rules, report: Report) {
	const pieces = wornPieces(doc.worn, rules).map((p) => p.piece);
	const said = new Set<string>();
	for (const place of ['head', 'torso', 'arms', 'legs']) {
		const here = pieces.filter((p) => p.covers.includes(place));
		const counted = stack(here).map((l) => l.piece);
		const idle = here.filter((p) => !counted.includes(p));
		for (const p of idle) {
			const text = `${p.name} adds nothing on the ${place}: only one base layer and one top layer count.`;
			if (!said.has(p.name)) report.add('info', 'layers', text);
			said.add(p.name);
		}
		if (!doc.worn.top && here.length > 1 && !said.has('choose')) {
			report.add('info', 'layers', 'Choose which armor is the base layer and which is on top.');
			said.add('choose');
		}
	}
}

/**
 * What still concerns a monster: things the ruleset does not have, choices left out, and a stated
 * number the arithmetic does not give. How it came by the rest is the GM's affair.
 */
const MONSTER_CODES = new Set(['unknown', 'banned', 'override', 'no-choice', 'no-value']);

/**
 * How strictly the issues bind. A player character's stand. An NPC may break the rules, though the
 * break is shown, and being the GM's own it needs no approval. A monster is built free-form.
 */
export function judge(list: Issue[], kind: CharacterDoc['kind']): Issue[] {
	if (kind === 'pc') return list;
	return list
		.filter((i) => kind === 'npc' || MONSTER_CODES.has(i.code))
		.map((i): Issue => {
			if (i.severity === 'error') return { ...i, severity: 'warning' };
			return i.severity === 'approval' ? { ...i, severity: 'info' } : i;
		});
}

function dedupe(list: Issue[]): Issue[] {
	const seen = new Set<string>();
	return list.filter((i) => {
		const k = `${i.severity}|${i.code}|${i.message}|${i.at ?? ''}`;
		if (seen.has(k)) return false;
		seen.add(k);
		return true;
	});
}
