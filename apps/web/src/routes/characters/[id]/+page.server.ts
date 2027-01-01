import {
	compactStatBlock,
	evaluate,
	statBlock,
	toMarkdown,
	toText,
	type CharacterDoc
} from '@sw-char/engine';
import { resolve } from '$app/paths';
import { aiOffered } from '#lib/server/ai.ts';
import { getDb, requireUser } from '#lib/server/app.ts';
import { listUsers, type SessionUser } from '#lib/server/auth.ts';
import {
	answerImplants,
	approveCharacter,
	approveItem,
	assignOwner,
	canEdit,
	cloneCharacter,
	getCharacter,
	grantAdvance,
	listVersions,
	removeCharacter,
	reopenCharacter,
	restoreVersion,
	setVisibility,
	submitCharacter,
	summarize,
	withdrawCharacter
} from '#lib/server/characters.ts';
import { implantRequest } from '#lib/implants.ts';
import type { Db } from '#lib/server/db.ts';
import { saveWords } from '#lib/server/flavor.ts';
import { listGroups, setMember } from '#lib/server/groups.ts';
import { logOf } from '#lib/server/log.ts';
import { conditionOf, docAsIs } from '#lib/server/play.ts';
import { act, orError } from '#lib/server/respond.ts';
import { rules } from '#lib/server/ruleset.ts';
import { entriesOf } from '#lib/server/world.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	const c = orError(() => getCharacter(db, user, params.id));
	const ev = evaluate(c.doc, rules);
	const shown = docAsIs(db, user, c);
	const block = statBlock(shown, ev, rules);
	const edit = canEdit(user, c);
	return {
		character: summarize(c),
		block,
		markdown: toMarkdown(block),
		text: toText(toMarkdown(block)),
		compact: toText(compactStatBlock(shown, ev, rules)),
		background: c.doc.background ? rules.name('background', c.doc.background) : undefined,
		concept: c.doc.concept,
		canEdit: edit,
		belongs: entriesOf(db, user, c.id),
		log: logOf(db, user, { kind: 'character', id: c.id }),
		buildable: c.doc.build.mode === 'ledger',
		// The rest is between the player and the GM; the party sees the sheet. Of an NPC or monster
		// the GM has shown, players likewise see the sheet and who it is, never the GM's notes.
		...(edit
			? {
					source: c.doc.source,
					ties: c.doc.ties,
					notes: c.doc.notes,
					issues: ev.issues,
					implants: implantsAsked(c.doc),
					versions: listVersions(db, user, c.id),
					ai: aiOffered(db, user),
					condition: conditionOf(db, user, c.id)
				}
			: {}),
		// The party, factions and encounters: the GM's.
		groups:
			user.role === 'gm'
				? listGroups(db, user).map((g) => ({
						id: g.id,
						name: g.name,
						count: g.members.find((m) => m.characterId === c.id)?.count ?? 0
					}))
				: undefined,
		players: user.role === 'gm' ? listUsers(db).map((u) => ({ id: u.id, name: u.displayName })) : []
	};
};

/** The implants a player asks for, and the rules they would break. */
function implantsAsked(doc: CharacterDoc) {
	const asked = implantRequest(doc, rules);
	if (!asked) return undefined;
	const now = new Set(evaluate(doc, rules).issues.map((i) => i.message));
	const then = evaluate({ ...doc, augmentations: doc.implantsAsked! }, rules).issues;
	return {
		...asked,
		breaks: then
			.filter((i) => (i.severity === 'error' || i.severity === 'warning') && !now.has(i.message))
			.map((i) => i.message)
	};
}

type Work = (db: Db, user: SessionUser, id: string, form: FormData) => string | void;

/** An action on this character: do it, then show the character again (or the page it names). */
const action = (work: Work) => async (event: RequestEvent) => {
	const user = requireUser(event.locals.user);
	const { id } = event.params;
	const form = await event.request.formData();
	return act(() => work(getDb(), user, id, form) ?? resolve('/characters/[id]', { id }));
};
const field = (form: FormData, name: string) => String(form.get(name) ?? '');

export const actions: Actions = {
	submit: action(submitCharacter),
	withdraw: action(withdrawCharacter),
	approve: action(approveCharacter),
	reopen: action(reopenCharacter),
	grant: action(grantAdvance),
	allow: action((db, user, id, f) =>
		approveItem(db, user, id, field(f, 'ref'), field(f, 'reason'))
	),
	implants: action((db, user, id, f) => answerImplants(db, user, id, field(f, 'agree') === 'yes')),
	share: action((db, user, id, f) =>
		setVisibility(db, user, id, field(f, 'visibility') === 'party' ? 'party' : 'owner')
	),
	group: action((db, user, id, f) =>
		setMember(db, user, field(f, 'group'), id, Number(field(f, 'count') || NaN))
	),
	words: action((db, user, id, f) =>
		saveWords(db, user, id, Number(field(f, 'base')), {
			name: field(f, 'name'),
			concept: field(f, 'concept'),
			ties: field(f, 'ties'),
			notes: field(f, 'notes')
		})
	),
	assign: action((db, user, id, f) => assignOwner(db, user, id, field(f, 'owner'))),
	restore: action((db, user, id, f) => {
		restoreVersion(db, user, id, Number(field(f, 'version')));
	}),
	clone: action((db, user, id) =>
		resolve('/characters/[id]', { id: cloneCharacter(db, user, id) })
	),
	remove: action((db, user, id) => {
		removeCharacter(db, user, id);
		return resolve('/');
	})
};
