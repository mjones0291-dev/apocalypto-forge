import { compactStatBlock, evaluate, toText } from '@sw-char/engine';
import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import type { SessionUser } from '#lib/server/auth.ts';
import { listCharacters, type Character } from '#lib/server/characters.ts';
import type { Db } from '#lib/server/db.ts';
import { deleteGroup, getGroup, setMember, shareParty, updateGroup } from '#lib/server/groups.ts';
import { docAsIs } from '#lib/server/play.ts';
import { act, orError } from '#lib/server/respond.ts';
import { rules } from '#lib/server/ruleset.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const user = requireUser(locals.user, 'gm');
	const db = getDb();
	const { members, ...group } = orError(() => getGroup(db, user, params.id));
	const all = listCharacters(db, user);
	const others = all.filter((c) => !members.some((m) => m.characterId === c.id));
	const named = (c: Character) => ({ id: c.id, name: c.doc.name });
	return {
		group,
		members: members.flatMap((m) => {
			const c = all.find((x) => x.id === m.characterId);
			if (!c) return [];
			const block = compactStatBlock(docAsIs(db, user, c), evaluate(c.doc, rules), rules);
			return [
				{
					id: c.id,
					name: c.doc.name,
					pc: c.doc.kind === 'pc',
					shared: c.visibility === 'party',
					count: m.count,
					block,
					text: toText(block)
				}
			];
		}),
		pcs: others.filter((c) => c.doc.kind === 'pc').map(named),
		others: others.filter((c) => c.doc.kind !== 'pc').map(named)
	};
};

type Work = (db: Db, user: SessionUser, id: string, form: FormData) => string | void;
const action = (work: Work) => async (event: RequestEvent) => {
	const user = requireUser(event.locals.user, 'gm');
	const { id } = event.params;
	const form = await event.request.formData();
	return act(() => work(getDb(), user, id, form) ?? resolve('/groups/[id]', { id }));
};
const field = (form: FormData, name: string) => String(form.get(name) ?? '');

export const actions: Actions = {
	update: action((db, user, id, f) =>
		updateGroup(db, user, id, { name: field(f, 'name'), notes: field(f, 'notes') })
	),
	member: action((db, user, id, f) =>
		setMember(db, user, id, field(f, 'character'), count(field(f, 'count')))
	),
	/** Player characters, one of each, as many as are ticked. */
	party: action((db, user, id, f) => {
		for (const c of f.getAll('character')) setMember(db, user, id, String(c), 1);
	}),
	share: action((db, user, id, f) => shareParty(db, user, id, field(f, 'share') === 'yes')),
	remove: action((db, user, id) => {
		deleteGroup(db, user, id);
		return resolve('/groups');
	})
};
/** An empty field is a mistake, not a zero. */
const count = (text: string) => (text.trim() ? Number(text) : NaN);
