import type { Actions, RequestEvent } from '@sveltejs/kit';
import { getDb, requireUser } from './app.ts';
import type { SessionUser } from './auth.ts';
import { listCharacters } from './characters.ts';
import type { Db } from './db.ts';
import { listFights } from './fights.ts';
import { removeLog, shareLog, type About, type LogInput, type Ref } from './log.ts';
import { act } from './respond.ts';
import { listWorld } from './world.ts';

/** "entry:abc", as the form and the links to it write what an entry is about. */
export function readRef(text: string): Ref | undefined {
	const [kind, id] = text.split(':');
	const known: About[] = ['character', 'entry', 'fight'];
	const of = known.find((k) => k === kind);
	return of && id ? { kind: of, id } : undefined;
}

export function readLog(form: FormData): LogInput {
	const field = (name: string) => String(form.get(name) ?? '');
	return {
		date: field('date'),
		...(field('time') ? { time: field('time') } : {}),
		title: field('title'),
		text: field('text'),
		gmNotes: field('gmNotes'),
		shared: form.get('shared') === 'yes',
		links: form.getAll('about').flatMap((a) => readRef(String(a)) ?? [])
	};
}

/** All that an entry can be about. */
export const listSubjects = (db: Db, user: SessionUser) => {
	const characters = listCharacters(db, user).map((c) => ({
		ref: `character:${c.id}`,
		name: c.doc.name,
		pc: c.doc.kind === 'pc'
	}));
	const world = listWorld(db, user).map((e) => ({
		ref: `entry:${e.id}`,
		name: e.name,
		place: e.kind === 'place'
	}));
	const named = (list: { ref: string; name: string }[]) =>
		list.map(({ ref, name }) => ({ ref, name }));
	return [
		{ label: 'Player characters', all: named(characters.filter((c) => c.pc)) },
		{ label: 'Places', all: named(world.filter((e) => e.place)) },
		{ label: 'Organizations', all: named(world.filter((e) => !e.place)) },
		{ label: 'NPCs and monsters', all: named(characters.filter((c) => !c.pc)) },
		{
			label: 'Fights',
			all: listFights(db, user).map((f) => ({ ref: `fight:${f.id}`, name: f.name }))
		}
	].filter((g) => g.all.length);
};

/** What can be done to an entry where it is listed. `back` is the page it is done from. */
export function logActions(back: (event: RequestEvent) => string) {
	const action =
		(work: (db: Db, user: SessionUser, id: string, form: FormData) => void) =>
		async (event: RequestEvent) => {
			const user = requireUser(event.locals.user, 'gm');
			const form = await event.request.formData();
			return act(() => {
				work(getDb(), user, String(form.get('id') ?? ''), form);
				return back(event);
			});
		};
	return {
		share: action((db, user, id, form) => shareLog(db, user, id, form.get('on') === 'yes')),
		remove: action(removeLog)
	} satisfies Actions;
}
