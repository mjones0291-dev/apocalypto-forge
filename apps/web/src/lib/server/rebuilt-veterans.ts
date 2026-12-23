import { isDeepStrictEqual } from 'node:util';
import { REBUILT } from './rebuilt-veterans.data.ts';

/**
 * Migration 10. On 22 December 2026 the veterans were rebuilt from their players' own Roll20
 * sheets, and the GM asked for the saved copies nobody has edited to follow. Both builds are
 * written out in the data file, not read from today's veterans, so that this does the same thing
 * whenever it runs. Migration 11 does the same with a table of its own, for the healer.
 */
interface SavedDoc {
	build?: { mode?: string; note?: string };
	targetAdvances?: number;
	setAdvances?: number;
	overrides?: unknown[];
	[key: string]: unknown;
}

const LEVEL = 18;
/** Brought up to date only where the copy still has them as issued. */
const EXTRAS = ['worn', 'gear', 'approvals'] as const;

/**
 * The rebuilt document, or undefined when the copy's build, implants or level are not as issued.
 * What the player has written (name, concept, notes and the like) is kept.
 */
export function rebuildVeteran(
	veteran: string,
	saved: unknown,
	table: typeof REBUILT = REBUILT
): SavedDoc | undefined {
	const builds = table[veteran];
	const doc = structuredClone(saved) as SavedDoc;
	if (!builds || !doc.build) return undefined;
	const { was, now } = structuredClone(builds);
	const build = { ...doc.build };
	// Where a build came from is not part of it.
	delete build.note;
	delete was.build.note;
	if (
		!isDeepStrictEqual(build, was.build) ||
		!isDeepStrictEqual(doc.augmentations, was.augmentations) ||
		doc.targetAdvances !== LEVEL ||
		doc.setAdvances !== undefined ||
		doc.overrides?.length
	)
		return undefined;
	doc.build = now.build;
	doc.augmentations = now.augmentations;
	for (const f of EXTRAS) if (isDeepStrictEqual(doc[f], was[f])) doc[f] = now[f];
	return doc;
}
