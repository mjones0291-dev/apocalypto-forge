import {
	stepOptions,
	type Advance,
	type CharacterDoc,
	type EdgeEntry,
	type Issue,
	type StepOptions
} from '@sw-char/engine';
import { EditSession, type SessionData } from './session.svelte.ts';

export type Ledger = Extract<CharacterDoc['build'], { mode: 'ledger' }>;

export const STEPS = [
	{ id: 'concept', name: 'Concept' },
	{ id: 'attributes', name: 'Attributes' },
	{ id: 'skills', name: 'Skills' },
	{ id: 'hindrances', name: 'Hindrances' },
	{ id: 'edges', name: 'Edges and powers' },
	{ id: 'advances', name: 'Advances' },
	{ id: 'implants', name: 'Implants' },
	{ id: 'gear', name: 'Gear' },
	{ id: 'review', name: 'Review' }
] as const;
export type StepId = (typeof STEPS)[number]['id'];

/** Creation's own checks, by the step that answers them. */
const CODE_STEPS: Record<string, StepId> = {
	'attribute-points': 'attributes',
	'skill-points': 'skills',
	'core-skill': 'skills',
	'hindrance-points': 'hindrances',
	'creation-edges': 'edges',
	'open-advances': 'advances',
	'too-many-advances': 'advances'
};

export interface BuilderData extends SessionData {
	/** The document as it stood when its settled part was settled. */
	settled: CharacterDoc;
	suggested: Advance[];
	/** One of the veterans: the build is the player's, the level the GM's. */
	veteran: boolean;
}

/**
 * A character built from creation and its Advances, and what this user may change of it. The
 * server applies the same limits when the character is saved.
 */
export class Builder extends EditSession {
	readonly suggested: Advance[];
	readonly veteran: boolean;
	private readonly settled: Ledger;

	step: StepId = $state('concept');
	/** The Advance open for editing. */
	slot: number | null = $state(null);

	readonly steps: StepOptions[] = $derived.by(() => stepOptions(this.snap, this.rules));

	constructor(data: BuilderData) {
		super(data);
		this.suggested = data.suggested;
		this.veteran = data.veteran;
		this.settled = data.settled.build as Ledger;
		if (this.creationLocked || this.veteran) this.step = 'advances';
	}

	get build(): Ledger {
		return this.doc.build as Ledger;
	}

	/** The level the character is built to, in Advances: those taken and those still open. */
	get target(): number {
		return this.doc.targetAdvances ?? this.build.advances.length;
	}

	// ---- what this user may change ---------------------------------------------

	/** An approved character is settled whole, for its player. */
	get buildLocked(): boolean {
		return !this.gm && this.status === 'approved';
	}
	get creationLocked(): boolean {
		return !this.gm && (this.status === 'approved' || this.doc.setAdvances !== undefined);
	}
	/** A player sets the level of a character of their own making, until any of it is settled. */
	get levelFree(): boolean {
		return this.gm || !(this.creationLocked || this.veteran);
	}
	advanceLocked(n: number): boolean {
		return this.buildLocked || (!this.gm && n <= (this.doc.setAdvances ?? 0));
	}
	/** Powers of a settled Edge that were already chosen when it was settled. */
	settledPowers(n: number, index = 0): string[] {
		if (this.gm) return [];
		if (n === 0) return this.settled.creation.edges[index]?.powers ?? [];
		const adv = this.settled.advances[n - 1];
		return adv && 'edge' in adv ? (adv.powers ?? []) : [];
	}

	// ---- changing Advances -------------------------------------------------------

	/** Build to another level, never below the Advances already chosen. */
	setLevel(n: number): void {
		this.doc.targetAdvances = Math.min(100, Math.max(this.build.advances.length, n));
	}

	setAdvance(n: number, adv: Advance): void {
		if (n <= this.build.advances.length) this.build.advances[n - 1] = adv;
		else this.build.advances.push(adv);
	}
	/** Take an Advance back; the ones after it move up. */
	dropAdvance(n: number): void {
		this.build.advances.splice(n - 1, 1);
	}
	/** Trade places with the Advance before, when neither is settled. */
	moveUp(n: number): void {
		const list = this.build.advances;
		const [a, b] = [list[n - 2], list[n - 1]];
		if (!a || !b || this.advanceLocked(n - 1)) return;
		list[n - 2] = b;
		list[n - 1] = a;
	}

	/** The options an Edge entry is judged by: at creation, after the Edges before it. */
	optionsFor(n: number, index: number): StepOptions | undefined {
		return n === 0 ? this.steps[0]?.creationEdge(index) : this.steps[n];
	}

	/** Go to where an issue is: its Advance, or the part of creation it concerns. */
	goTo(issue: Issue): void {
		const n = issue.at?.match(/^Advance (\d+)$/)?.[1];
		if (n) {
			this.step = 'advances';
			this.slot = Number(n);
			return;
		}
		const kind = issue.ref?.split(':')[0] ?? '';
		this.step =
			CODE_STEPS[issue.code] ??
			({ skill: 'skills', hindrance: 'hindrances', edge: 'edges', power: 'edges' } as const)[
				kind as 'skill'
			] ??
			'edges';
	}
}

/** An Edge entry from an Advance, and back. */
export function toEntry(adv: Extract<Advance, { edge: string }>): EdgeEntry {
	const { edge, ...rest } = adv;
	return { id: edge, ...rest };
}
export function toAdvance(entry: EdgeEntry): Advance {
	const { id, ...rest } = entry;
	return { edge: id, ...rest };
}
