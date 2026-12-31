import {
	MAINSTAYS,
	readCard,
	type Amendment,
	type Answer,
	type CommunityOutcome,
	type Figures,
	type Mainstay
} from '@sw-char/engine';
import { CharacterError } from './characters.ts';

/** Reads the forms of a community sheet. */
const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
/** An empty field is a mistake, not a zero. */
const number = (text: string) => (text ? Number(text) : NaN);

/**
 * What a form says about the roll that is waiting. Only what `was` shows is read: its questions,
 * modifiers, dice and cards. A die left empty stays as it was thrown.
 */
export function readAmendment(form: FormData, was: CommunityOutcome): Amendment {
	const answers: Record<string, Answer> = {};
	for (const q of was.questions) {
		const name = `q:${q.key}`;
		if (q.kind === 'tick') answers[q.key] = form.has(name);
		else if (q.kind === 'number') {
			const n = number(field(form, name));
			if (!Number.isFinite(n) || n < q.min || n > q.max)
				throw new CharacterError(400, `${q.label}: give a number from ${q.min} to ${q.max}.`);
			answers[q.key] = n;
		} else if (form.has(name)) answers[q.key] = field(form, name).slice(0, 200);
	}
	const dice: Record<string, number[]> = {};
	for (const d of was.dice) {
		const typed = (d.aces ? [0] : d.faces.map((_, i) => i)).map((i) =>
			field(form, `d:${d.key}:${i}`)
		);
		if (typed.some(Boolean)) dice[d.key] = typed.map((t, i) => (t ? Number(t) : d.faces[i]!));
	}
	const cards: Record<string, string> = {};
	for (const c of was.cards) {
		const typed = field(form, `c:${c.key}`);
		if (!typed) continue;
		const card = readCard(typed);
		if (!card)
			throw new CharacterError(400, `“${typed}” is not a card. Type it as “10 of hearts”.`);
		cards[c.key] = card;
	}
	const value = field(form, 'other');
	const other = value ? Number(value) : 0;
	if (!Number.isInteger(other) || Math.abs(other) > 20)
		throw new CharacterError(400, 'Give the extra modifier as a whole number.');
	const benny = field(form, 'benny').slice(0, 60);
	return {
		answers,
		dice,
		cards,
		mods: Object.fromEntries(was.mods.map((m) => [m.id, form.has(`m:${m.id}`)])),
		...(was.roll ? { other: { value: other, reason: field(form, 'reason').slice(0, 80) } } : {}),
		...(form.get('spend') === 'yes' ? { benny } : {})
	};
}

/** The figures of a sheet, for the engine to check. */
export function readFigures(form: FormData): Figures {
	const agreements = field(form, 'agreements')
		.split('\n')
		.map((a) => a.trim())
		.filter(Boolean);
	if (agreements.length > 20 || agreements.some((a) => a.length > 80))
		throw new CharacterError(400, 'Give at most 20 trade agreements, with short names.');
	return {
		population: number(field(form, 'population')),
		food: number(field(form, 'food')),
		limit: number(field(form, 'limit')),
		morale: number(field(form, 'morale')) as Figures['morale'],
		economy: number(field(form, 'economy')) as Figures['economy'],
		force: number(field(form, 'force')) as Figures['force'],
		road: form.has('road'),
		agreements,
		out: Object.fromEntries(MAINSTAYS.map((m) => [m, form.has(`out:${m}`)])) as Record<
			Mainstay,
			boolean
		>,
		fields: number(field(form, 'fields')),
		scrap: number(field(form, 'scrap'))
	};
}
