import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import type { SessionUser } from '#lib/server/auth.ts';
import { listCharacters } from '#lib/server/characters.ts';
import { listSheets } from '#lib/server/communities.ts';
import type { Db } from '#lib/server/db.ts';
import { logOf } from '#lib/server/log.ts';
import { act, orError } from '#lib/server/respond.ts';
import {
	addLink,
	ANY_PLAYER,
	branchOf,
	fightFrom,
	getEntry,
	groupFrom,
	listLinks,
	listPeople,
	listWorld,
	removeEntry,
	removeLink,
	seenEntry,
	setPerson,
	shareEntry,
	shareLink,
	sharePerson
} from '#lib/server/world.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Players get `seen` and nothing else; so does the GM with `?as=player`. */
export const load: PageServerLoad = ({ locals, params, url }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	const about = { kind: 'entry', id: params.id } as const;
	if (user.role !== 'gm')
		return {
			preview: false,
			seen: orError(() => seenEntry(db, user, params.id)),
			sheet: listSheets(db, user).some((s) => s.id === params.id),
			log: logOf(db, user, about)
		};
	const entry = orError(() => getEntry(db, user, params.id));
	if (url.searchParams.get('as') === 'player')
		return {
			preview: true,
			...(entry.shared
				? {
						seen: seenEntry(db, ANY_PLAYER, params.id),
						sheet: listSheets(db, user, true).some((s) => s.id === params.id),
						log: logOf(db, ANY_PLAYER, about)
					}
				: { unseen: { id: entry.id, name: entry.name } })
		};

	const all = listWorld(db, user);
	const byId = new Map(all.map((e) => [e.id, e]));
	const brief = (id: string) => {
		const e = byId.get(id);
		return e && { id: e.id, name: e.name, shared: e.shared };
	};
	const people = listPeople(db, user, entry.id);
	const inside = branchOf(db, user, entry.id).slice(1);
	return {
		preview: false,
		sheet: listSheets(db, user).some((s) => s.id === entry.id),
		log: logOf(db, user, about),
		entry,
		inside: { all: inside.length, hidden: inside.filter((e) => !e.shared).length },
		parent: entry.parentId ? brief(entry.parentId) : undefined,
		within: all.flatMap((e) => (e.parentId === entry.id ? [brief(e.id)!] : [])),
		links: listLinks(db, user, entry.id).map((l) => ({ ...l, other: brief(l.id)! })),
		people,
		others: all
			.filter((e) => e.id !== entry.id)
			.map((e) => ({ id: e.id, name: e.name, kind: e.kind })),
		roster: listCharacters(db, user)
			.filter((c) => !people.some((p) => p.id === c.id))
			.map((c) => ({ id: c.id, name: c.doc.name, pc: c.doc.kind === 'pc' }))
	};
};

type Work = (db: Db, user: SessionUser, id: string, form: FormData) => string | void;
const action = (work: Work) => async (event: RequestEvent) => {
	const user = requireUser(event.locals.user, 'gm');
	const { id } = event.params;
	const form = await event.request.formData();
	return act(() => work(getDb(), user, id, form) ?? resolve('/world/[id]', { id }));
};
const field = (form: FormData, name: string) => String(form.get(name) ?? '');
const on = (form: FormData) => field(form, 'on') === 'yes';
/** An empty field is a mistake, not a zero. */
const count = (text: string) => (text.trim() ? Number(text) : NaN);
const ticked = (form: FormData) =>
	form.getAll('who').map((c) => ({
		characterId: String(c),
		count: count(field(form, `count:${String(c)}`))
	}));

export const actions: Actions = {
	share: action((db, user, id, f) => shareEntry(db, user, id, on(f))),
	remove: action((db, user, id) => {
		removeEntry(db, user, id);
		return resolve('/world');
	}),
	link: action((db, user, id, f) =>
		addLink(db, user, id, field(f, 'to'), field(f, 'kind'), field(f, 'note'))
	),
	shareLink: action((db, user, _id, f) =>
		shareLink(db, user, field(f, 'from'), field(f, 'to'), field(f, 'kind'), on(f))
	),
	unlink: action((db, user, _id, f) =>
		removeLink(db, user, field(f, 'from'), field(f, 'to'), field(f, 'kind'))
	),
	person: action((db, user, id, f) =>
		setPerson(db, user, id, field(f, 'character'), count(field(f, 'count')), field(f, 'role'))
	),
	sharePerson: action((db, user, id, f) => sharePerson(db, user, id, field(f, 'character'), on(f))),
	group: action((db, user, id, f) =>
		resolve('/groups/[id]', { id: groupFrom(db, user, id, ticked(f)) })
	),
	fight: action((db, user, id, f) =>
		resolve('/fights/[id]', { id: fightFrom(db, user, id, ticked(f)) })
	)
};
