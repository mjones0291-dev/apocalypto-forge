import { evaluate, roll20Character, roll20Command, type Roll20Character } from '@sw-char/engine';
import { deflateRawSync } from 'node:zlib';
import type { Character } from './characters.ts';
import { rules } from './ruleset.ts';

/** The Mod script, bundled into the server build, for the page that explains it. */
export const importScript = Object.values(
	import.meta.glob<string>('../../../../../roll20/apoc-import.js', {
		query: '?raw',
		import: 'default',
		eager: true
	})
)[0]!;

const exported = (c: Character): Roll20Character =>
	roll20Character(c.id, c.doc, evaluate(c.doc, rules), rules);

/** What the GM pastes into Roll20's chat. It holds the GM's notes, so only the GM gets it. */
export function importCommand(characters: Character[]): Response {
	return new Response(
		roll20Command(characters.map(exported), (b) => deflateRawSync(b, { level: 9 })),
		{
			headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'private, no-store' }
		}
	);
}
