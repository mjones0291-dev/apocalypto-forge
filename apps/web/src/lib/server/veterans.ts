import { Advance, CharacterDoc } from '@sw-char/engine';
import { parse } from 'yaml';

/**
 * Section 16's characters, ready to put on the roster. Section 16 sets most of their Advances; the
 * GM ruled (December 2026) that those are where a player starts, not what the player must keep, so
 * nothing about them is settled until the GM approves the character. They are the engine's golden fixtures,
 * bundled into the server build as text (nothing is read from disk at run time).
 */
const files = import.meta.glob<string>('../../../../../packages/engine/fixtures/veterans/*.yaml', {
	query: '?raw',
	import: 'default',
	eager: true
});

export interface Veteran {
	id: string;
	doc: CharacterDoc;
	/** Section 16's natural picks for the open Advances. */
	suggested: Advance[];
}

export const veterans: Veteran[] = Object.entries(files)
	.map(([file, text]) => {
		const raw = parse(text) as { character: unknown; suggested?: unknown[] };
		const doc = CharacterDoc.parse(raw.character);
		delete doc.setAdvances;
		return {
			id: file.replace(/^.*\/|\.yaml$/g, ''),
			doc,
			suggested: (raw.suggested ?? []).map((a) => Advance.parse(a))
		};
	})
	.sort((a, b) => (a.doc.name < b.doc.name ? -1 : 1));

export function veteran(id: string | null | undefined): Veteran | undefined {
	return veterans.find((v) => v.id === id);
}
