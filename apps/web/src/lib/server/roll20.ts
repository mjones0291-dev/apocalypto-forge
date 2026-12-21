import { evaluate, roll20Character, roll20Text, type Roll20Character } from '@sw-char/engine';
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

/** What the GM pastes into a Roll20 handout. It holds the GM's notes, so only the GM gets it. */
export function handoutText(characters: Character[]): Response {
	return new Response(roll20Text(characters.map(exported)), {
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'private, no-store' }
	});
}
