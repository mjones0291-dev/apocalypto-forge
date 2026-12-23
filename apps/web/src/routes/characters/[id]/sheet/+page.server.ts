import {
	characterSheet,
	evaluate,
	netDice,
	RANK_NAMES,
	rankForAdvances,
	signedNumber,
	stepOptions,
	type CharacterDoc
} from '@sw-char/engine';
import { getDb, requireUser } from '#lib/server/app.ts';
import { canEdit, getCharacter } from '#lib/server/characters.ts';
import { conditionOf } from '#lib/server/play.ts';
import { orError } from '#lib/server/respond.ts';
import { rules } from '#lib/server/ruleset.ts';
import { describeAdvance } from '#lib/format.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	const c = orError(() => getCharacter(db, user, params.id));
	const ev = evaluate(c.doc, rules);
	const sheet = characterSheet(c.doc, ev, rules);
	return {
		id: c.id,
		sheet: {
			...sheet,
			weapons: sheet.weapons.map((w) => ({
				...w,
				roll: netDice(w),
				why: w.penalties.map((p) => `${signedNumber(p.value)} ${p.reason}`).join(', ')
			}))
		},
		condition: conditionOf(db, user, c.id),
		background: c.doc.background ? rules.name('background', c.doc.background) : undefined,
		concept: c.doc.concept,
		player: c.doc.kind === 'pc' ? c.ownerName : undefined,
		// The party sees the sheet; how it was built, ties and notes are the player's and the GM's.
		...(canEdit(user, c) ? { ties: c.doc.ties, notes: c.doc.notes, ledger: ledger(c.doc) } : {})
	};
};

/** Each Advance in words, under the Rank it was taken at. */
function ledger(doc: CharacterDoc) {
	if (doc.build.mode !== 'ledger') return [];
	const steps = stepOptions(doc, rules);
	const taken = doc.build.advances.map((adv, i) => ({
		n: i + 1,
		rank: RANK_NAMES[rankForAdvances(i + 1)],
		text: steps[i + 1] ? describeAdvance(adv, steps[i + 1]!.state, rules) : ''
	}));
	const open = Math.max(0, (doc.targetAdvances ?? 0) - taken.length);
	return [
		...taken,
		...Array.from({ length: open }, (_, i) => {
			const n = taken.length + i + 1;
			return { n, rank: RANK_NAMES[rankForAdvances(n)], text: '' };
		})
	];
}
