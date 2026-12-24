/** Choices that a player's forms have in common, with what each takes from the roll. */
import type { AttackMatter } from '@sw-char/engine';

export const COVER: [number, string][] = [
	[0, 'No cover'],
	[-2, 'Light cover, −2'],
	[-4, 'Medium cover, −4'],
	[-6, 'Heavy cover, −6'],
	[-8, 'Near total, −8']
];
export type Part = Exclude<NonNullable<AttackMatter['shots'][number]['called']>, 'weapon'>;
export const PARTS: [Part, string][] = [
	['arm', 'At the arm, −2'],
	['leg', 'At the leg, −2'],
	['hand', 'At the hand, −4'],
	['head', 'At the head, −4'],
	['face', 'At the face, −5'],
	['vitals', 'At the vitals, −4']
];
