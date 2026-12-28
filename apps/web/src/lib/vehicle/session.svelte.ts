import type { CompiledRuleset, VehicleArea } from '@sw-char/data';
import { evaluateVehicle, Rules, type VehicleDoc } from '@sw-char/engine';
import type { Status } from '../builder/session.svelte.ts';

export interface VehicleSessionData {
	id: string;
	version: number;
	status: Status;
	doc: VehicleDoc;
	gm: boolean;
	/** The GM's own design, which needs nobody's approval. */
	gmOwned: boolean;
	ruleset: CompiledRuleset;
}

type Words = 'maker' | 'dimensions' | 'concept' | 'appearance' | 'notes';

/** A vehicle being edited: the design, what the engine makes of it, and saving. */
export class VehicleSession {
	readonly id: string;
	readonly gm: boolean;
	readonly gmOwned: boolean;
	readonly rules: Rules;

	doc: VehicleDoc = $state()!;
	status: Status = $state('draft');
	private version = $state(0);
	private savedText = $state('');
	saving = $state(false);
	message = $state('');

	/** The engine reads a plain copy, never the reactive proxy. */
	readonly snap: VehicleDoc = $derived.by(() => $state.snapshot(this.doc) as VehicleDoc);
	readonly ev = $derived.by(() =>
		evaluateVehicle(this.snap, this.rules, { gmOwned: this.gmOwned })
	);
	private readonly text = $derived.by(() => JSON.stringify(this.snap));
	readonly dirty = $derived.by(() => this.text !== this.savedText);
	/** Approved, and in its player's hands: only loads and words may change. */
	readonly locked = $derived.by(() => this.status === 'approved' && !this.gm);

	constructor(data: VehicleSessionData) {
		this.id = data.id;
		this.gm = data.gm;
		this.gmOwned = data.gmOwned;
		this.rules = new Rules(data.ruleset);
		this.doc = data.doc;
		this.status = data.status;
		this.version = data.version;
		this.savedText = JSON.stringify(data.doc);
	}

	/** Set an optional field, or leave it out when it is empty. */
	put(field: Words, value: string): void {
		if (value.trim()) this.doc[field] = value;
		else delete this.doc[field];
	}

	/** The areas as the GM sets them, or as the player would have them. */
	get areas(): VehicleArea[] {
		return this.gm ? this.doc.advanced : (this.doc.advancedAsked ?? this.doc.advanced);
	}
	setArea(area: VehicleArea, on: boolean): void {
		const next = this.areas.filter((a) => a !== area);
		if (on) next.push(area);
		if (this.gm) {
			this.doc.advanced = next;
			return;
		}
		const now = this.doc.advanced;
		// Back to what there is: nothing is asked for.
		if (next.length === now.length && next.every((a) => now.includes(a)))
			delete this.doc.advancedAsked;
		else this.doc.advancedAsked = next;
	}

	addMod(id: string): void {
		const names = this.rules.get('vehicle-mod', id)?.takes;
		const had = names ? undefined : this.doc.mods.find((m) => m.id === id);
		if (had) had.count++;
		else this.doc.mods.push({ id, count: 1 });
	}

	/** Set the load of one load slot; none closes the gap. */
	setLoad(slot: number, id: string): void {
		if (!id) this.doc.loads.splice(slot, 1);
		else if (slot < this.doc.loads.length) this.doc.loads[slot] = id;
		else this.doc.loads.push(id);
	}
	setLoadSlots(n: number): void {
		this.doc.loadSlots = n;
		if (this.doc.loads.length > n) this.doc.loads = this.doc.loads.slice(0, n);
	}
	setLoadOption(id: string, on: boolean): void {
		this.doc.loadOptions = this.doc.loadOptions.filter((x) => x !== id);
		if (on) this.doc.loadOptions.push(id);
		else this.doc.loads = this.doc.loads.filter((x) => x !== id);
	}

	async save(): Promise<boolean> {
		if (this.saving) return false;
		if (!this.snap.name.trim()) {
			this.message = 'Give the vehicle a name first.';
			return false;
		}
		if (this.snap.equipment.some((e) => !e.name.trim())) {
			this.message = 'Name each piece of other equipment, or take it off.';
			return false;
		}
		if (this.snap.weights.some((w) => !w.item.trim())) {
			this.message = 'Name each thing that has a weight, or take it off.';
			return false;
		}
		this.saving = true;
		this.message = '';
		const sent = this.text;
		try {
			const res = await fetch(`/vehicles/${this.id}`, {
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
