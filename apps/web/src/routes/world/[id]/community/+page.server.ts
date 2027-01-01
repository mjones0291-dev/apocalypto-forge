import { DRAFTS, type ByHand, type DraftKind } from '@sw-char/engine';
import { fail } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { getDb, requireUser } from '#lib/server/app.ts';
import type { SessionUser } from '#lib/server/auth.ts';
import { monthTurns } from '#lib/server/calendar.ts';
import { CharacterError } from '#lib/server/characters.ts';
import {
	acceptRoll,
	amendRoll,
	beginRoll,
	changeByHand,
	draftOutcome,
	dropRoll,
	getCommunity,
	removeSheet,
	saveSheetNotes,
	seenCommunity,
	shareSheet,
	startSheet,
	undoLast
} from '#lib/server/communities.ts';
import { readAmendment, readFigures } from '#lib/server/community-form.ts';
import type { Db } from '#lib/server/db.ts';
import { act, orError } from '#lib/server/respond.ts';
import { getEntry } from '#lib/server/world.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Players get `seen` and nothing else; so does the GM with `?as=player`. */
export const load: PageServerLoad = ({ locals, params, url }) => {
	const user = requireUser(locals.user);
	const db = getDb();
	if (user.role !== 'gm')
		return { preview: false, seen: orError(() => seenCommunity(db, params.id)) };
	const entry = orError(() => getEntry(db, user, params.id));
	const place = { id: entry.id, name: entry.name, kind: entry.kind };
	const whole = orError(() => getCommunity(db, user, params.id));
	if (url.searchParams.get('as') === 'player')
		return {
			preview: true,
			place,
			...(whole?.shared && whole.placeShared ? { seen: seenCommunity(db, params.id) } : {})
		};
	return { preview: false, place, whole, moon: monthTurns(db, user) };
};

type Work = (db: Db, user: SessionUser, id: string, form: FormData) => { look: boolean } | void;
/** The page stays where it is, and says why when something is refused. */
const action = (work: Work) => async (event: RequestEvent) => {
	const user = requireUser(event.locals.user, 'gm');
	const form = await event.request.formData();
	try {
		return { look: work(getDb(), user, event.params.id, form)?.look ?? false, message: '' };
	} catch (err) {
		if (err instanceof CharacterError)
			return fail(err.status, { look: false, message: err.message });
		throw err;
	}
};
const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
const on = (form: FormData, name = 'on') => field(form, name) === 'yes';
const base = (form: FormData) => Number(field(form, 'revision'));

function handAsk(f: FormData): ByHand {
	const id = Number(field(f, 'id'));
	const what = field(f, 'do');
	const by = field(f, 'by') === 'others' ? 'others' : 'community';
	const text = field(f, 'text').slice(0, 300);
	switch (what) {
		case 'month':
			return { do: what, label: text.slice(0, 60) };
		case 'set':
			return { do: what, figures: readFigures(f), why: text };
		case 'fixed':
		case 'over':
			return { do: what, id, how: text };
		case 'work':
			return {
				do: what,
				...(field(f, 'id') ? { id } : {}),
				name: text,
				...(field(f, 'weeks') ? { weeks: Number(field(f, 'weeks')) } : {}),
				feeds: f.has('feeds')
			};
		case 'finished':
			return { do: what, id, raise: f.has('raise') };
		case 'abandoned':
			return { do: what, id };
		case 'pledge':
			return { do: what, by, text };
		case 'pledged':
			return { do: what, id, kept: on(f, 'kept') };
		case 'note':
			return { do: what, text: field(f, 'text').slice(0, 2000) };
	}
	throw new CharacterError(400, 'That cannot be done on a community sheet.');
}

export const actions: Actions = {
	start: async ({ locals, params, request }) => {
		const user = requireUser(locals.user, 'gm');
		const form = await request.formData();
		return act(() => {
			startSheet(getDb(), user, params.id, readFigures(form));
			return resolve('/world/[id]/community', { id: params.id });
		});
	},
	remove: async ({ locals, params }) => {
		const user = requireUser(locals.user, 'gm');
		return act(() => {
			removeSheet(getDb(), user, params.id);
			return resolve('/world/[id]', { id: params.id });
		});
	},
	begin: action((db, user, id, f) => {
		const kind = field(f, 'kind') as DraftKind;
		if (!DRAFTS.includes(kind))
			throw new CharacterError(400, 'That cannot be rolled for a community.');
		beginRoll(db, user, id, base(f), kind, field(f, 'of') ? Number(field(f, 'of')) : undefined);
	}),
	amend: action((db, user, id, f) =>
		amendRoll(db, user, id, base(f), readAmendment(f, draftOutcome(db, user, id)))
	),
	accept: action((db, user, id, f) => ({
		look: !acceptRoll(db, user, id, base(f), readAmendment(f, draftOutcome(db, user, id)), {
			note: field(f, 'note'),
			gmNote: field(f, 'gmNote')
		})
	})),
	drop: action((db, user, id, f) => dropRoll(db, user, id, base(f))),
	undo: action((db, user, id, f) => undoLast(db, user, id, base(f))),
	hand: action((db, user, id, f) =>
		changeByHand(db, user, id, base(f), handAsk(f), field(f, 'gmNote'))
	),
	notes: action((db, user, id, f) => saveSheetNotes(db, user, id, base(f), field(f, 'notes'))),
	share: action((db, user, id, f) => shareSheet(db, user, id, on(f)))
};
