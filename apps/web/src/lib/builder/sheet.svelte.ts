import { sheetOptions, type CharacterDoc } from '@sw-char/engine';
import { EditSession, type SessionData } from './session.svelte.ts';

export type Sheet = Extract<CharacterDoc['build'], { mode: 'sheet' }>;

export const SHEET_STEPS = [
	{ id: 'basics', name: 'Basics' },
	{ id: 'skills', name: 'Skills' },
	{ id: 'abilities', name: 'Abilities' },
	{ id: 'edges', name: 'Edges and Hindrances' },
	{ id: 'gear', name: 'Gear' },
	{ id: 'more', name: 'Implants and overrides' }
] as const;
export type SheetStep = (typeof SHEET_STEPS)[number]['id'];

/** An NPC or monster entered as a finished sheet: every number is the GM's to set. */
export class SheetBuilder extends EditSession {
	step: SheetStep = $state('basics');
	/** What the finished sheet may still take. */
	readonly options = $derived.by(() => sheetOptions(this.snap, this.rules)!);

	constructor(data: SessionData) {
		super(data);
	}

	get build(): Sheet {
		return this.doc.build as Sheet;
	}
}
