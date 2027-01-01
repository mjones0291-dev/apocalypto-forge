import { CharacterError } from './characters.ts';
import type { PassageAsk } from './passage.ts';

/** Reads the form of what falls due. Only the rows it says it showed are read. */
const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
function number(form: FormData, name: string, what: string): number | undefined {
	const text = field(form, name).replace('−', '-');
	if (!text) return undefined;
	const n = Number(text);
	if (!Number.isFinite(n)) throw new CharacterError(400, `${what}: “${text}” is not a number.`);
	return n;
}
const optional = <K extends string, T>(key: K, value: T | undefined) =>
	(value === undefined ? {} : { [key]: value }) as { [k in K]?: T };

export function readPassage(form: FormData): PassageAsk {
	const shown = (what: string) => form.getAll(what).map(String);
	const store = (name: 'rations' | 'fodder') =>
		shown('store').includes(name)
			? {
					[name]: {
						on: form.has(`on-${name}`),
						...optional('amount', number(form, `amount-${name}`, 'How much is eaten'))
					}
				}
			: {};
	return {
		weather: shown('weather'),
		...store('rations'),
		...store('fodder'),
		rest: Object.fromEntries(
			shown('rest').map((id) => [
				id,
				{
					on: form.has(`rests-${id}`),
					...optional('levels', number(form, `levels-${id}`, 'Levels of Fatigue'))
				}
			])
		),
		heal: Object.fromEntries(
			shown('heal').map((id) => {
				const typed: Record<number, { die?: number; wild?: number }> = {};
				for (let i = 0; i < Number(field(form, `rolls-${id}`)); i++) {
					const die = number(form, `die-${id}-${i}`, 'What the Vigor die came to');
					const wild = number(form, `wild-${id}-${i}`, 'What the Wild Die came to');
					if (die !== undefined || wild !== undefined)
						typed[i] = { ...optional('die', die), ...optional('wild', wild) };
				}
				return [
					id,
					{
						on: form.has(`heals-${id}`),
						...optional('from', field(form, `from-${id}`) || undefined),
						...optional('other', number(form, `other-${id}`, 'Support')),
						typed
					}
				];
			})
		),
		log: form.has('log')
	};
}
