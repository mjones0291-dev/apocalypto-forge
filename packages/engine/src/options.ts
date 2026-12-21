/**
 * What a character may choose at each step, and why not. Every option is tried on a copy of the
 * state with the checks `evaluate` runs, so the builder never offers what the engine refuses.
 */
import { ATTRIBUTE_IDS, type RankId } from '@sw-char/data';
import type { Advance, CharacterDoc, EdgeEntry } from './character.ts';
import type { Die } from './dice.ts';
import {
	Checker,
	judge,
	replay,
	Report,
	sheetState,
	takeAdvance,
	type Issue,
	type StepState
} from './evaluate.ts';
import type { Rules } from './rules.ts';
import { arcaneBackground, cloneState, knownPowers, type State } from './state.ts';

/**
 * ok: legal now. gm: legal once the GM agrees. breaks: breaks a rule, as an NPC may. blocked: may
 * not be taken. `reasons` says why.
 */
export type OptionStatus = 'ok' | 'gm' | 'breaks' | 'blocked';

export interface Option {
	id: string;
	status: OptionStatus;
	reasons: string[];
}

export interface SkillOption extends Option {
	/** The skill Advance entry this option adds. */
	raise: string | { id: string; specialization?: string };
	/** What it costs of the Advance's 2 points. */
	cost: number;
	/** The die it reaches; undefined for a further specialization. */
	die?: Die;
	specialization?: string;
}

type SkillRaise = Extract<Advance, { skills: unknown }>['skills'][number];

const raiseId = (r: SkillRaise) => (typeof r === 'string' ? r : r.id);

function option(id: string, raw: Issue[], kind: CharacterDoc['kind']): Option {
	if (kind !== 'pc') {
		// Only the breaks matter: the GM needs no one's leave.
		const breaks = judge(
			raw.filter((i) => i.severity === 'error'),
			kind
		);
		return {
			id,
			status: breaks.length ? 'breaks' : 'ok',
			reasons: [...new Set(breaks.map((i) => i.message))]
		};
	}
	const issues = raw;
	const errors = issues.filter((i) => i.severity === 'error');
	const approvals = issues.filter((i) => i.severity === 'approval');
	const pick = errors.length ? errors : approvals;
	return {
		id,
		status: errors.length ? 'blocked' : approvals.length ? 'gm' : 'ok',
		reasons: [...new Set(pick.map((i) => i.message))]
	};
}

/** The choices open at one step of a ledger: 0 is creation's Edges, n is Advance n. */
export class StepOptions {
	readonly n: number;
	readonly rank: RankId;
	/** The character before this step (for creation, with the Edges already chosen). */
	readonly state: State;

	constructor(
		private readonly step: StepState,
		private readonly doc: CharacterDoc,
		private readonly rules: Rules
	) {
		this.n = step.n;
		this.rank = step.rank;
		this.state = step.state;
	}

	/**
	 * For creation: the options for the Edge at `index`, which is judged after the Edges listed
	 * before it only.
	 */
	creationEdge(index: number): StepOptions {
		const state = { ...this.state, edges: this.state.edges.slice(0, index) };
		return new StepOptions({ ...this.step, state }, this.doc, this.rules);
	}

	/** For a finished sheet: the options for the Edge at `index`, judged beside all the others. */
	without(index: number): StepOptions {
		const state = { ...this.state, edges: this.state.edges.filter((_, i) => i !== index) };
		return new StepOptions({ ...this.step, state }, this.doc, this.rules);
	}

	private get at(): string {
		return this.n === 0 ? 'creation' : `Advance ${this.n}`;
	}

	private checker(): { check: Checker; issues: Issue[] } {
		const report = new Report();
		const check = new Checker(this.rules, report, this.doc.options.veteranSpecializations);
		return { check, issues: report.issues };
	}

	/** GM approvals already on the document settle the question. */
	private settle(issues: Issue[]): Issue[] {
		const approved = new Set(this.doc.approvals.map((a) => a.ref));
		return issues.filter((i) => !(i.severity === 'approval' && i.ref && approved.has(i.ref)));
	}

	/** Try a whole Advance here. */
	advance(adv: Advance): Option {
		const { check, issues } = this.checker();
		const tracker = {
			...this.step.tracker,
			attributeRanks: new Set(this.step.tracker.attributeRanks)
		};
		takeAdvance(adv, this.n, cloneState(this.state), tracker, check);
		return option('', this.settle(issues), this.doc.kind);
	}

	edge(entry: EdgeEntry): Option {
		const { check, issues } = this.checker();
		check.edge(entry, cloneState(this.state), this.rank, this.at, this.n === 0);
		return option(entry.id, this.settle(issues), this.doc.kind);
	}

	edges(): Option[] {
		return this.rules.all('edge').map((e) => this.edge({ id: e.id }));
	}

	/** What an Edge that names something may name; undefined when it takes free text or nothing. */
	choices(edgeId: string): Option[] | undefined {
		const takes = this.rules.get('edge', edgeId)?.takes;
		const ids =
			takes === 'arcane-background'
				? this.rules.all('arcane-background').map((a) => a.id)
				: takes === 'skill'
					? [...this.state.skills.keys()]
					: takes === 'trait'
						? [...ATTRIBUTE_IDS, ...this.state.skills.keys()]
						: takes === 'power'
							? knownPowers(this.state)
							: undefined;
		return ids?.map((id) => ({ ...this.edge({ id: edgeId, choice: id }), id }));
	}

	/** How many powers an Edge brings: an Arcane Background's first ones, New Powers' two. */
	powerSlots(entry: EdgeEntry): number {
		const item = this.rules.get('edge', entry.id);
		if (!item) return 0;
		const ab = item.grants ?? (item.takes === 'arcane-background' ? entry.choice : undefined);
		const starting = ab ? (this.rules.get('arcane-background', ab)?.startingPowers ?? 0) : 0;
		return item.effects
			.map((e) => this.rules.effect(e))
			.reduce((n, e) => n + (e.type === 'stat' && e.stat === 'powers' ? e.value : 0), starting);
	}

	/** The powers an Edge taken here could bring: the background's list, and what the GM may allow. */
	powers(entry: EdgeEntry): Option[] {
		const item = this.rules.get('edge', entry.id);
		const abId =
			item?.grants ??
			(item?.takes === 'arcane-background' ? entry.choice : undefined) ??
			arcaneBackground(this.state, this.rules);
		const ab = abId ? this.rules.get('arcane-background', abId) : undefined;
		if (!ab) return [];
		const known = new Set(knownPowers(this.state));
		return this.rules
			.all('power')
			.filter((p) => ab.powerList === 'any' || ab.powerList.includes(p.id) || p.access === 'gm')
			.map((p) => {
				const { check, issues } = this.checker();
				check.power(p.id, abId, this.state, this.rank, this.at);
				const o = option(p.id, this.settle(issues), this.doc.kind);
				return known.has(p.id)
					? { id: p.id, status: 'blocked', reasons: [`${p.name} is already known.`] }
					: o;
			});
	}

	attributes(): Option[] {
		return ATTRIBUTE_IDS.map((a) => ({ ...this.advance({ attribute: a }), id: a }));
	}

	/** Skill raises that fit in this Advance beside the raises already picked. */
	skills(picked: SkillRaise[] = []): SkillOption[] {
		const spent = this.skillCost(picked).cost;
		const out: SkillOption[] = [];
		const consider = (raise: SkillRaise, extra: Partial<SkillOption>) => {
			const id = raiseId(raise);
			const both = this.skillCost([...picked, raise]);
			const o = option(id, this.settle(both.issues), this.doc.kind);
			out.push({ ...o, raise, cost: both.cost - spent, ...extra });
		};
		for (const s of this.rules.all('skill')) {
			const have = this.state.skills.get(s.id);
			if (!have) {
				consider(s.id, { die: 4 });
				continue;
			}
			consider(s.id, have.die < 12 ? { die: (have.die + 2) as Die } : {});
			if (!s.specialized) continue;
			// Craft is open-ended: the player names the specialization.
			if (!s.specializations?.length) {
				const id = s.id;
				consider({ id, specialization: 'any' }, { raise: { id, specialization: '' } });
			}
			for (const spec of s.specializations ?? [])
				if (!have.specializations.includes(spec))
					consider({ id: s.id, specialization: spec }, { specialization: spec });
		}
		return out;
	}

	private skillCost(raises: SkillRaise[]): { cost: number; issues: Issue[] } {
		if (!raises.length) return { cost: 0, issues: [] };
		const { check, issues } = this.checker();
		const cost = takeAdvance(
			{ skills: raises },
			this.n,
			cloneState(this.state),
			this.step.tracker,
			check
		);
		return { cost, issues };
	}

	/** Hindrances an Advance can buy down or off. */
	hindrances(): (Option & { to: 'minor' | 'removed' })[] {
		return this.state.hindrances.map((h) => {
			const both = this.rules.get('hindrance', h.id)?.severity === 'minor-or-major';
			const to = h.major && both ? 'minor' : 'removed';
			return { ...this.advance({ hindrance: h.id, to }), id: h.id, to };
		});
	}
}

/** Every step's options, creation first and the next open Advance last. */
export function stepOptions(doc: CharacterDoc, rules: Rules): StepOptions[] {
	if (doc.build.mode !== 'ledger') return [];
	const steps: StepOptions[] = [];
	const check = new Checker(rules, new Report(), doc.options.veteranSpecializations);
	replay(doc, doc.build, rules, check, (s) => steps.push(new StepOptions(s, doc, rules)));
	return steps;
}

/** The options for a finished sheet (an NPC's or a monster's): what fits it as it stands. */
export function sheetOptions(doc: CharacterDoc, rules: Rules): StepOptions | undefined {
	if (doc.build.mode !== 'sheet') return undefined;
	const state = sheetState(doc, doc.build, rules);
	const step: StepState = {
		n: 0,
		rank: state.rank,
		state,
		tracker: { attributeRanks: new Set(), lastAttribute: -1 }
	};
	return new StepOptions(step, doc, rules);
}
