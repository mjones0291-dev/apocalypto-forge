import type { Actions, RequestEvent } from '@sveltejs/kit';
import { getDb, requireUser } from './app.ts';
import type { SessionUser } from './auth.ts';
import { acceptDay, deleteDayRoll, rerollDay, rollDay } from './day-roll.ts';
import type { Db } from './db.ts';
import { act } from './respond.ts';
import { drawWeather, holdWeather, removeWeather, setWeather } from './weather.ts';

const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
/** Left out when empty; what is no number is refused further on. */
const number = (form: FormData, name: string) =>
	field(form, name) ? Number(field(form, name)) : undefined;
/** What each die came to, if it was rolled at the table. */
const typed = (form: FormData, id: string) => ({
	dice: [number(form, `die-${id}`) ?? null],
	wild: number(form, `wild-${id}`) ?? null
});

/** What is done to a day's weather and its Vigor roll. The form names the day, or the page is of it. */
export function weatherActions(back: (event: RequestEvent) => string) {
	const action =
		(work: (db: Db, user: SessionUser, date: string, form: FormData) => void) =>
		async (event: RequestEvent) => {
			const user = requireUser(event.locals.user, 'gm');
			const form = await event.request.formData();
			return act(() => {
				work(getDb(), user, event.params.date ?? field(form, 'date'), form);
				return back(event);
			});
		};
	return {
		draw: action((db, user, date, f) => {
			const days = number(f, 'days');
			drawWeather(db, user, date, {
				...(field(f, 'through') ? { through: field(f, 'through') } : {}),
				card: field(f, 'card'),
				...(days === undefined ? {} : { days }),
				reading: field(f, 'reading')
			});
		}),
		setWeather: action((db, user, date, f) =>
			setWeather(db, user, date, {
				band: field(f, 'band'),
				condition: field(f, 'condition'),
				days: number(f, 'days') ?? 1
			})
		),
		hold: action((db, user, date, f) => holdWeather(db, user, date, field(f, 'on') === 'yes')),
		removeWeather: action((db, user, date) => removeWeather(db, user, date)),
		roll: action((db, user, date, f) =>
			rollDay(db, user, date, {
				wet: field(f, 'wet'),
				rations: field(f, 'rations'),
				fought: f.get('fought') === 'yes',
				people: f.getAll('who').map((w) => {
					const id = String(w);
					return {
						id,
						kit: f.get(`kit-${id}`) === 'yes',
						other: number(f, `other-${id}`) ?? 0,
						typed: typed(f, id)
					};
				})
			})
		),
		reroll: action((db, user, date, f) => {
			const id = field(f, 'id');
			rerollDay(db, user, date, id, typed(f, id));
		}),
		accept: action((db, user, date) => acceptDay(db, user, date)),
		removeRoll: action((db, user, date) => deleteDayRoll(db, user, date))
	} satisfies Actions;
}
