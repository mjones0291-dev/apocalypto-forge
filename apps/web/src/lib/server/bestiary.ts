import {
	compactStatBlock,
	evaluate,
	ProfileFile,
	resolveProfiles,
	type CharacterDoc
} from '@sw-char/engine';
import { parse } from 'yaml';
import { rules, RULESET_ID } from './ruleset.ts';

/**
 * Section 24's NPCs and creatures, ready to put on the roster. They are the engine's own test
 * profiles, bundled into the server build as text. Only the GM's pages may use this module.
 */
const files = import.meta.glob<string>('../../../../../packages/engine/fixtures/bestiary/*.yaml', {
	query: '?raw',
	import: 'default',
	eager: true
});

export interface BestiaryEntry {
	id: string;
	name: string;
	group: string;
	doc: CharacterDoc;
	/** The one-paragraph stat block, for the list. */
	compact: string;
	/** What the source prints otherwise: "Section 24 prints toughness 11 (2)." */
	differs: string[];
}

const LABELS: Record<string, string> = {
	toughness: 'Toughness',
	parry: 'Parry',
	pace: 'Pace',
	fear: 'Fear',
	runningDie: 'running die'
};

export const bestiary: BestiaryEntry[] = resolveProfiles(
	Object.values(files).map((text) => ProfileFile.parse(parse(text))),
	RULESET_ID
).map((p) => ({
	id: p.id,
	name: p.name,
	group: p.group,
	doc: p.doc,
	compact: compactStatBlock(p.doc, evaluate(p.doc, rules), rules),
	differs: Object.keys(p.profile.differs ?? {}).map(
		(k) =>
			`${p.doc.source ?? 'The source'} prints ${LABELS[k] ?? k} ${p.profile.printed?.[k as 'pace']}; the rules give the figure here.`
	)
}));

export function bestiaryEntry(id: string): BestiaryEntry | undefined {
	return bestiary.find((e) => e.id === id);
}
