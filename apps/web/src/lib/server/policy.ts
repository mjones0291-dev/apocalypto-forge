import { isDeepStrictEqual } from 'node:util';
import type { CharacterDoc } from '@sw-char/engine';

/**
 * What a player may change. The browser sends the whole document, so the server decides:
 * fields that belong to the GM are taken from the stored version, and a change to anything
 * already settled is refused.
 */
export class PolicyError extends Error {}

type Ledger = Extract<CharacterDoc['build'], { mode: 'ledger' }>;
export type Status = 'draft' | 'submitted' | 'approved';

/** Fields a player may still change once the GM has approved the character. */
const PLAY_FIELDS = [
	'concept',
	'ties',
	'gear',
	'worn',
	'carry',
	'implantsAsked',
	'powerNotes',
	'notes'
] as const;

/** A player asks for implants and the GM installs them; asking for those there are is no request. */
function asking(stored: CharacterDoc, doc: CharacterDoc): CharacterDoc {
	if (!doc.implantsAsked || !isDeepStrictEqual(doc.implantsAsked, stored.augmentations)) return doc;
	const out = { ...doc };
	delete out.implantsAsked;
	return out;
}

/**
 * `settled` is the version the lock dates from (the character as it was approved, or as the GM
 * set it): what it left open can be changed until the GM approves the character. `issued` is one
 * of the veterans, whose level is not the player's to change though the build is.
 */
export function playerEdit(
	stored: CharacterDoc,
	next: CharacterDoc,
	status: Status,
	settled: CharacterDoc,
	issued = false
): CharacterDoc {
	if (status === 'approved') {
		if (!isDeepStrictEqual(next.build, stored.build) || next.name !== stored.name)
			throw new PolicyError(
				'This character is approved; ask the GM to grant an Advance or reopen it.'
			);
		const out: CharacterDoc = { ...stored };
		for (const f of PLAY_FIELDS) {
			delete out[f];
			if (next[f] !== undefined) Object.assign(out, { [f]: next[f] });
		}
		return asking(stored, out);
	}
	if (stored.build.mode !== 'ledger' || next.build.mode !== 'ledger')
		throw new PolicyError('A player character is built from creation and Advances.');

	const build: Ledger = { ...next.build };
	if (stored.build.note !== undefined) build.note = stored.build.note;
	else delete build.note;
	const n = stored.setAdvances;
	if (n !== undefined && !keepsSettled(settled, { ...next, build }, n))
		throw new PolicyError(
			n
				? `Creation and the first ${n} Advances are set; only the GM changes them.`
				: 'Creation is set; only the GM changes it.'
		);

	return asking(stored, {
		...next,
		build,
		// The GM's to give.
		schema: stored.schema,
		ruleset: stored.ruleset,
		kind: stored.kind,
		wildCard: stored.wildCard,
		augmentations: stored.augmentations,
		approvals: stored.approvals,
		overrides: stored.overrides,
		abilities: stored.abilities,
		source: stored.source,
		// How far a new character is built is the player's choice. A veteran's level, or any once
		// something is settled, is the GM's to raise.
		targetAdvances:
			stored.setAdvances === undefined && !issued
				? (next.targetAdvances ?? stored.targetAdvances)
				: stored.targetAdvances,
		setAdvances: stored.setAdvances
	});
}

/**
 * Creation and the first `n` Advances must stand as stored, but for what they leave open: the
 * wording of a skill or Hindrance ("Language (the player names it)") and power choices not yet
 * made.
 */
export function keepsSettled(settled: CharacterDoc, next: CharacterDoc, n: number): boolean {
	if (settled.build.mode !== 'ledger' || next.build.mode !== 'ledger') return false;
	const a = settledPart(settled.build, n);
	const b = settledPart(next.build, n);
	const powersKept = a.powers.every((list, i) => list.every((p, j) => b.powers[i]?.[j] === p));
	return powersKept && isDeepStrictEqual(a.rest, b.rest);
}

function settledPart(build: Ledger, n: number) {
	const c = build.creation;
	const advances = build.advances.slice(0, n);
	const edges = [...c.edges, ...advances.filter((x) => 'edge' in x)];
	return {
		powers: edges.map((e) => e.powers ?? []),
		rest: {
			creation: {
				...c,
				skills: c.skills.map((s) => ({ ...s, text: undefined })),
				hindrances: c.hindrances.map((h) => ({ ...h, text: undefined })),
				edges: c.edges.map((e) => ({ ...e, powers: undefined }))
			},
			advances: advances.map((x) => {
				if ('edge' in x) return { ...x, powers: undefined };
				if (!('skills' in x)) return x;
				return {
					skills: x.skills.map((s) =>
						typeof s === 'string' ? { id: s, text: undefined } : { ...s, text: undefined }
					)
				};
			})
		}
	};
}
