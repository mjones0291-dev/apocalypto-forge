import type { CompiledRuleset } from '@sw-char/data';
import {
	evaluate,
	Rules,
	stepOptions,
	type Advance,
	type CharacterDoc,
	type EdgeEntry,
	type Issue,
	type StepOptions
} from '@sw-char/engine';

export type Ledger = Extract<CharacterDoc['build'], { mode: 'ledger' }>;
export type Status = 'draft' | 'submitted' | 'approved';

export const STEPS = [
	{ id: 'concept', name: 'Concept' },
	{ id: 'attributes', name: 'Attributes' },
	{ id: 'skills', name: 'Skills' },
	{ id: 'hindrances', name: 'Hindrances' },
	{ id: 'edges', name: 'Edges and powers' },
	{ id: 'advances', name: 'Advances' },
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
	'creation-edges': 'edges'
};

export interface BuilderData {
	id: string;
	version: number;
	status: Status;
	doc: CharacterDoc;
	/** The document as it stood when its settled part was settled. */
	settled: CharacterDoc;
	suggested: Advance[];
	gm: boolean;
	ruleset: CompiledRuleset;
}

/**
 * The character being edited: the document, everything the engine derives from it, and what this
 * user may change. The server applies the same limits when the character is saved.
 */
export class Builder {
	readonly id: string;
	readonly gm: boolean;
	readonly rules: Rules;
	readonly suggested: Advance[];
	private readonly settled: Ledger;

	doc: CharacterDoc = $state()!;
	status: Status = $state('draft');
	step: StepId = $state('concept');
	/** The Advance open for editing. */
	slot: number | null = $state(null);

	private version = $state(0);
	private savedText = $state('');
	saving = $state(false);
	message = $state('');

	/** The engine reads a plain copy, never the reactive proxy. */
	readonly snap: CharacterDoc = $derived.by(() => $state.snapshot(this.doc) as CharacterDoc);
	readonly ev = $derived.by(() => evaluate(this.snap, this.rules));
	readonly steps: StepOptions[] = $derived.by(() => stepOptions(this.snap, this.rules));
	private readonly text = $derived.by(() => JSON.stringify(this.snap));
	readonly dirty = $derived.by(() => this.text !== this.savedText);

	constructor(data: BuilderData) {
		this.id = data.id;
		this.gm = data.gm;
		this.rules = new Rules(data.ruleset);
		this.suggested = data.suggested;
		this.settled = data.settled.build as Ledger;
		this.doc = data.doc;
		this.status = data.status;
		this.version = data.version;
		this.savedText = JSON.stringify(data.doc);
		if (this.creationLocked) this.step = 'advances';
	}

	get build(): Ledger {
		return this.doc.build as Ledger;
	}

	/** Advances whose choice may be made: the character's allowance. */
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

	// ---- saving --------------------------------------------------------------------

	async save(): Promise<boolean> {
		if (this.saving) return false;
		if (!this.snap.name.trim()) {
			this.message = 'Give the character a name first.';
			return false;
		}
		this.saving = true;
		this.message = '';
		const sent = this.text;
		try {
			const res = await fetch(`/characters/${this.id}`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: `{"base":${this.version},"doc":${sent}}`
			});
			const body = (await res.json().catch(() => ({}))) as {
				version?: number;
				status?: Status;
				message?: string;
			};
			if (!res.ok || !body.version || !body.status) {
				this.message =
					res.status === 401
						? 'You have been signed out. Sign in again in another tab, then save here.'
						: (body.message ?? 'The server could not save this. Try again.');
				return false;
			}
			this.version = body.version;
			this.status = body.status;
			// Anything typed while the save was on its way is still unsaved.
			this.savedText = sent;
			this.message = 'Saved.';
			return true;
		} catch {
			this.message = 'No connection to the server; nothing was saved.';
			return false;
		} finally {
			this.saving = false;
		}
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
