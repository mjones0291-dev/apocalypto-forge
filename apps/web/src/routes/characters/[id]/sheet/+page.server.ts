import {
	characterSheet,
	evaluate,
	gunKey,
	loadedIn,
	magsFor,
	netDice,
	RANK_NAMES,
	rankForAdvances,
	signedNumber,
	stepOptions,
	type CharacterDoc,
	type WeaponLine
} from '@sw-char/engine';
import { getDb, requireUser } from '#lib/server/app.ts';
import { canEdit, getCharacter } from '#lib/server/characters.ts';
import { conditionOf, docAsIs, type Condition } from '#lib/server/play.ts';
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
	const heavy = sheet.burden.agility;
	const condition = conditionOf(db, user, c.id);
	const gear = docAsIs(db, user, c).gear;
	return {
		id: c.id,
		sheet: {
			...sheet,
			weapons: sheet.weapons.map((w) => ({
				...w,
				// Every weapon's skill is linked to Agility, which the load and the armor hinder.
				roll: netDice({ ...w, modifier: w.modifier + heavy }),
				now: inGun(w, condition),
				mount:
					w.mounted === undefined || w.mountOnly
						? undefined
						: netDice({ ...w, modifier: w.mounted + heavy }),
				why: [...w.penalties, ...(heavy ? [{ value: heavy, reason: 'burden' }] : [])]
					.map((p) => `${signedNumber(p.value)} ${p.reason}`)
					.join(', ')
			})),
			gear: sheet.gear.map((g, i) => ({ ...g, now: gear[i]! }))
		},
		condition,
		background: c.doc.background ? rules.name('background', c.doc.background) : undefined,
		concept: c.doc.concept,
		player: c.doc.kind === 'pc' ? c.ownerName : undefined,
		// The party sees the sheet; how it was built, ties and notes are the player's and the GM's.
		...(canEdit(user, c) ? { ties: c.doc.ties, notes: c.doc.notes, ledger: ledger(c.doc) } : {})
	};
};

/** What is in the gun this line fires from, and in its other magazines. */
function inGun(w: WeaponLine, now: Condition | undefined) {
	const g = now?.profile.gear.guns.find((x) => x.key === gunKey(w));
	if (!g || !now) return undefined;
	return {
		loaded: loadedIn(now.state, g).loaded,
		mags: magsFor(now.state, g).map((m) => m.loaded)
	};
}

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
