import { evaluate, type CharacterDoc, type Issue, type Rules } from '@sw-char/engine';

/** What an issue is about, whatever Advance it stands at once `gone` is taken out. */
function keyOf(x: Issue, gone?: number): string {
	const moved = (s: string | undefined) =>
		s?.replace(/\bAdvance (\d+)\b/g, (whole, d: string) =>
			gone !== undefined && Number(d) > gone ? `Advance ${Number(d) - 1}` : whole
		);
	return JSON.stringify([x.code, x.ref, moved(x.at), moved(x.message)]);
}

/** The document with Advance `n` taken out; the ones after it move up. */
function without(doc: CharacterDoc, n: number): CharacterDoc {
	if (doc.build.mode !== 'ledger') return doc;
	return {
		...doc,
		build: { ...doc.build, advances: doc.build.advances.filter((_, i) => i !== n - 1) }
	};
}

/**
 * The rules problems that taking out Advance `n` would cause: those the build does not have
 * already. Each is placed at the number its Advance would have afterwards.
 */
export function problemsFromRemoving(doc: CharacterDoc, n: number, rules: Rules): Issue[] {
	const isProblem = (x: Issue) =>
		x.code !== 'too-many-advances' &&
		(x.severity === 'error' ||
			x.severity === 'approval' ||
			// What an NPC or monster breaks is only a warning.
			(doc.kind !== 'pc' && x.severity === 'warning' && !x.code.startsWith('open-')));
	const had = evaluate(doc, rules)
		.issues.filter(isProblem)
		.filter((x) => x.at !== `Advance ${n}`)
		.map((x) => keyOf(x, n));
	return evaluate(without(doc, n), rules)
		.issues.filter(isProblem)
		.filter((x) => {
			const i = had.indexOf(keyOf(x));
			if (i >= 0) had.splice(i, 1);
			return i < 0;
		});
}
