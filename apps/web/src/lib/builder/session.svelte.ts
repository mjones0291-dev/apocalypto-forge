import type { CompiledRuleset } from '@sw-char/data';
import { evaluate, Rules, type CharacterDoc } from '@sw-char/engine';

export type Status = 'draft' | 'submitted' | 'approved';

export interface SessionData {
	id: string;
	version: number;
	status: Status;
	doc: CharacterDoc;
	gm: boolean;
	ruleset: CompiledRuleset;
}

/**
 * A character being edited: the document, what the engine derives from it, and saving. The step
 * by step builder and the finished-sheet editor each add their own choices.
 */
export class EditSession {
	readonly id: string;
	readonly gm: boolean;
	readonly rules: Rules;

	doc: CharacterDoc = $state()!;
	status: Status = $state('draft');

	private version = $state(0);
	private savedText = $state('');
	saving = $state(false);
	message = $state('');

	/** The engine reads a plain copy, never the reactive proxy. */
	readonly snap: CharacterDoc = $derived.by(() => $state.snapshot(this.doc) as CharacterDoc);
	readonly ev = $derived.by(() => evaluate(this.snap, this.rules));
	private readonly text = $derived.by(() => JSON.stringify(this.snap));
	readonly dirty = $derived.by(() => this.text !== this.savedText);

	constructor(data: SessionData) {
		this.id = data.id;
		this.gm = data.gm;
		this.rules = new Rules(data.ruleset);
		this.doc = data.doc;
		this.status = data.status;
		this.version = data.version;
		this.savedText = JSON.stringify(data.doc);
	}

	/** An NPC or monster may break the rules; the builder says so and lets it. */
	get loose(): boolean {
		return this.doc.kind !== 'pc';
	}

	/** Set an optional field, or leave it out of the document when it is empty. */
	put<K extends 'background' | 'concept' | 'ties' | 'source' | 'notes'>(
		field: K,
		value: string
	): void {
		if (value) this.doc[field] = value;
		else delete this.doc[field];
	}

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
