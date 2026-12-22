import { readFileSync } from 'node:fs';
import { CharacterDoc } from '@sw-char/engine';
import { parse } from 'yaml';

/**
 * For the tests: a veteran as Section 16 built it and the app offered it until 22 December 2026,
 * which is how older saved copies stand. Most have two of their 18 Advances open.
 */
export function section16(id: string): CharacterDoc {
	const url = new URL(
		`../../../../../packages/engine/fixtures/section-16/${id}.yaml`,
		import.meta.url
	);
	const raw = parse(readFileSync(url, 'utf8')) as { character: unknown };
	const doc = CharacterDoc.parse(raw.character);
	delete doc.setAdvances;
	return doc;
}
