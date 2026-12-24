import type { CharacterDoc, Rules } from '@sw-char/engine';
import { traitName } from './format.ts';

type Implant = CharacterDoc['augmentations'][number];

export const IMPLANT_TYPES = { cyber: 'Cyber', biotech: 'Biotech' } as const;

/** "Skill Bonus: Shooting". */
export const implantName = (a: Implant, rules: Rules): string =>
	`${rules.name('augmentation', a.id)}${a.choice ? `: ${traitName(a.choice, rules)}` : ''}`;

export const implantWhen = (n: number | undefined): string =>
	n === undefined ? 'after the last Advance' : n ? `after Advance ${n}` : 'at creation';

/** What the player asks to have put in and taken out; an implant that is changed is in both. */
export function implantRequest(
	doc: CharacterDoc,
	rules: Rules
): { added: string[]; removed: string[] } | undefined {
	if (!doc.implantsAsked) return undefined;
	const dated = doc.build.mode === 'ledger';
	const text = (a: Implant) =>
		`${implantName(a, rules)} (${IMPLANT_TYPES[a.type].toLowerCase()}${dated ? `, ${implantWhen(a.installed)}` : ''})`;
	const added = doc.implantsAsked.map(text);
	const removed = doc.augmentations.map(text).filter((t) => {
		const i = added.indexOf(t);
		if (i >= 0) added.splice(i, 1);
		return i < 0;
	});
	return { added, removed };
}
