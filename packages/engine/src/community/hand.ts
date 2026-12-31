/** What the GM does to a community's sheet by hand, with no dice. */
import { shortageText } from './month.ts';
import {
	checkFigures,
	CommunityError,
	MAINSTAY_NAMES,
	MAINSTAYS,
	MEASURE_NAMES,
	MEASURES,
	type Change,
	type Community,
	type CommunityStep,
	type Figures
} from './state.ts';

export type ByHand =
	| { do: 'month'; label: string }
	| { do: 'set'; figures: Figures; why: string }
	/** Mended or brought in; `how` is for everyone to read. */
	| { do: 'fixed'; id: number; how: string }
	| { do: 'over'; id: number; how: string }
	| { do: 'work'; id?: number; name: string; weeks?: number; feeds: boolean }
	| { do: 'finished'; id: number; raise: boolean }
	| { do: 'abandoned'; id: number }
	| { do: 'pledge'; by: 'community' | 'others'; text: string }
	| { do: 'pledged'; id: number; kept: boolean }
	| { do: 'note'; text: string };

const words = (text: string, what: string) => {
	const t = text.trim();
	if (!t) throw new CommunityError(what);
	return t;
};
const found = <T extends { id: number }>(list: T[], id: number): T => {
	const it = list.find((x) => x.id === id);
	if (!it) throw new CommunityError('That is no longer on the sheet.');
	return it;
};

/** What was set, in words, leaving out what is as it was. */
function told(c: Community, f: Figures): string[] {
	const lines: string[] = [];
	const say = (name: string, was: string | number, is: string | number) => {
		if (was !== is) lines.push(`${name}: ${was} to ${is}.`);
	};
	say('Population', c.population, f.population);
	say('Food-days', c.food, f.food);
	say('The stores hold', c.limit, f.limit);
	for (const m of MEASURES) say(MEASURE_NAMES[m], `d${c[m]}`, `d${f[m]}`);
	if (c.road !== f.road)
		lines.push(f.road ? 'The road to market is open.' : 'The road to market is closed.');
	for (const a of f.agreements)
		if (!c.agreements.includes(a)) lines.push(`Trade agreement made: ${a}.`);
	for (const a of c.agreements)
		if (!f.agreements.includes(a)) lines.push(`Trade agreement ended: ${a}.`);
	for (const m of MAINSTAYS)
		if (c.out[m] !== f.out[m])
			lines.push(`${MAINSTAY_NAMES[m]}: ${f.out[m] ? 'out of action' : 'working again'}.`);
	say('Herds, greenhouses and fields', c.fields, f.fields);
	say('Scrap silver, in pounds', c.scrap, f.scrap);
	return lines;
}

export function byHand(c: Community, ask: ByHand, gmNote = ''): CommunityStep {
	const step = (title: string, changes: Change[], ...lines: string[]): CommunityStep => ({
		kind: ask.do,
		title,
		lines: lines.filter(Boolean),
		changes,
		...(gmNote.trim() ? { gmNote: gmNote.trim() } : {})
	});
	switch (ask.do) {
		case 'month': {
			const label = words(ask.label, 'Name the month.');
			return step(label, [
				{ do: 'until', when: 'month' },
				{ do: 'month', label }
			]);
		}
		case 'set': {
			const figures = checkFigures({
				...ask.figures,
				agreements: [...new Set(ask.figures.agreements.map((a) => a.trim()).filter(Boolean))]
			});
			const lines = told(c, figures);
			if (!lines.length) throw new CommunityError('Nothing on the sheet is different.');
			return step(ask.why.trim() || 'The sheet is changed', [{ do: 'set', figures }], ...lines);
		}
		case 'fixed': {
			const it = found(c.shortages, ask.id);
			return step(
				it.kind === 'fuel' ? 'Fuel is no longer short' : 'Working again',
				[{ do: 'fixed', id: it.id }],
				shortageText(it),
				ask.how.trim()
			);
		}
		case 'over': {
			const it = found(c.lasting, ask.id);
			return step(
				`Over: ${it.label}${it.detail ? ` (${it.detail})` : ''}`,
				[{ do: 'over', id: it.id }],
				ask.how.trim()
			);
		}
		case 'work': {
			const name = words(ask.name, 'Name the work.');
			if (ask.id !== undefined) found(c.works, ask.id);
			if (
				ask.weeks !== undefined &&
				(!Number.isInteger(ask.weeks) || ask.weeks < 0 || ask.weeks > 999)
			)
				throw new CommunityError('Give the weeks of work as a number.');
			const work = {
				name,
				feeds: ask.feeds,
				...(ask.weeks === undefined ? {} : { weeks: ask.weeks })
			};
			return step(
				ask.id === undefined ? `Work begins: ${name}` : `Work changed: ${name}`,
				[{ do: 'work', ...(ask.id === undefined ? {} : { id: ask.id }), work }],
				ask.weeks === undefined ? '' : `Weeks of work left: ${ask.weeks}.`,
				ask.feeds ? 'Its laborers eat 2d6 food-days a month.' : ''
			);
		}
		case 'finished': {
			const it = found(c.works, ask.id);
			const up = ask.raise && c.morale < 12;
			return step(
				`Finished: ${it.name}`,
				[
					{ do: 'worked', id: it.id },
					...(up ? [{ do: 'die', which: 'morale', n: 1 } as const] : [])
				],
				up ? `Morale: d${c.morale} to d${c.morale + 2}.` : ''
			);
		}
		case 'abandoned': {
			const it = found(c.works, ask.id);
			return step(`Given up: ${it.name}`, [{ do: 'worked', id: it.id }]);
		}
		case 'pledge': {
			const text = words(ask.text, 'Say what is promised.');
			return step(
				ask.by === 'community' ? 'The community promises' : 'The community is promised',
				[{ do: 'pledge', pledge: { by: ask.by, text } }],
				text
			);
		}
		case 'pledged': {
			const it = found(c.pledges, ask.id);
			return step(
				ask.kept ? 'A promise is kept' : 'A promise is broken or let go',
				[{ do: 'pledged', id: it.id }],
				it.text
			);
		}
		case 'note':
			return step('Note', [], words(ask.text, 'Write the note.'));
	}
}
