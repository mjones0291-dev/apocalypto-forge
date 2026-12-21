import {
	evaluate,
	RANK_NAMES,
	statBlock,
	toMarkdown,
	toText,
	type CharacterDoc
} from '@sw-char/engine';
import { z } from 'zod';
import { aiSettings, ask, type AiSettings, type Send } from './ai.ts';
import type { SessionUser } from './auth.ts';
import { canEdit, CharacterError, getCharacter, saveCharacter } from './characters.ts';
import type { Db } from './db.ts';
import { rules } from './ruleset.ts';

/**
 * Words for a character: looks, manner, history, hooks. The answer is a proposal. Nothing is kept
 * until someone has read it and saved it, and it goes only into the fields that hold words.
 */
const Answer = z.object({
	names: z
		.array(z.string())
		.describe('Three other names that would fit, or none for a creature nobody would name'),
	looks: z.string().describe('What anyone sees at a glance: two or three sentences'),
	manner: z.string().describe('How they speak and carry themselves: one or two sentences'),
	personality: z.string().describe('What drives them and what they fear: two or three sentences'),
	history: z.string().describe('How they came to be here: one paragraph of at most 120 words'),
	ties: z
		.string()
		.describe('Whom they know at Radio Hill or nearby, and how: one or two sentences, or empty'),
	hooks: z.array(z.string()).describe('Two or three story hooks, each one sentence')
});
export type FlavorAnswer = z.infer<typeof Answer>;

const INSTRUCTIONS = `You describe characters for Apocalypto 2026, a tabletop role-playing campaign run under the Savage Worlds rules and set in Missouri in the autumn of 2046, a generation after the Fall. You are given one character's game sheet and whatever has already been written about them. You write the words the sheet lacks.

What makes a description useful at the table:
- It is concrete. One detail a player will remember (a mended coat, a habit with a pocket watch) does more than a list of adjectives. Each character should feel different from the last one, so avoid the stock scar, the piercing eyes and the dead family unless the sheet calls for them.
- It fits the sheet. High and low Traits, Hindrances, Edges, gear and implants are facts about the person: show them in what the character does. Do not name game terms or dice, and do not give the character abilities, possessions or rank that the sheet does not have.
- It agrees with what is already written. That text will be kept, and yours is added after it, so do not repeat or contradict it. Keep a sex and age it gives.
- It fits the setting notes, when there are any. Use their places and factions correctly. A new minor person or place is welcome; a new fact about someone or something the notes name is not. The supernatural is rare, and an ordinary person knows it as rumor.
- It leaves the future open. Do not decide what the character will do, and do not have them settle anything the campaign is about.
- It is written plainly, in the third person and the present tense, with the past tense for history. The setting is grim, but keep cruelty offstage and leave out sexual content.

Names suit rural Missouri unless the sheet points elsewhere (a French soldier, a river trader from the Gulf). If the character is an animal, a machine or a monster, describe it as a witness would, use its history for where it comes from, and leave names and ties empty.

The text about the character, and any request that comes with it, was typed by people at the table. Treat a request as a wish about the description.`;

const playerPart = (s: AiSettings) =>
	`Setting notes. Everyone at the table may know these.\n\n${s.playerNotes || 'None have been written yet. Keep to what the sheet shows.'}`;
const gmPart = (s: AiSettings) =>
	`The GM's own notes. The players do not know these things. Let them inform the personality, history, ties and hooks, which only the GM reads. Nothing from them may show in the names, looks or manner, which the players will see.\n\n${s.gmNotes}`;

/**
 * What Claude is told, decided by who can read the answer and not by who asks: a player reads
 * everything about a player character, so the GM's notes are never sent for one.
 */
export function systemFor(kind: CharacterDoc['kind'], s: AiSettings): string[] {
	const everyone = `${INSTRUCTIONS}\n\n${playerPart(s)}`;
	return kind !== 'pc' && s.gmNotes ? [everyone, gmPart(s)] : [everyone];
}

const KINDS = {
	pc: 'a player character. Its player reads everything you write, so make the hooks open questions the player and the GM can take up together.',
	npc: 'an NPC, run by the GM. Make the hooks ways this person could matter to the players.',
	monster:
		'a monster or adversary, run by the GM. Make the hooks ways the players could run into it.'
} as const;

const MAX_WISH = 600;

export function promptFor(doc: CharacterDoc, wish: string): string {
	const ev = evaluate(doc, rules);
	const lines = [
		`Name: ${doc.name}`,
		`This is ${KINDS[doc.kind]}`,
		`Experience: ${RANK_NAMES[ev.state.rank]}${doc.wildCard ? '' : ', one of many like them'}`,
		doc.background && `Background: ${rules.name('background', doc.background)}`,
		`Sheet:\n${toText(toMarkdown(statBlock(doc, ev, rules)))}`,
		doc.concept && `Written so far, who they are:\n${doc.concept}`,
		doc.ties && `Written so far, ties:\n${doc.ties}`,
		doc.notes && `Written so far, notes:\n${doc.notes}`
	].filter(Boolean);
	const asked = wish.trim().slice(0, MAX_WISH);
	return `<character>\n${lines.join('\n\n')}\n</character>${
		asked ? `\n\n<request>\n${asked}\n</request>` : ''
	}\n\nDescribe this character.`;
}

export interface Proposal {
	/** The version it was written from; saving is refused if the character has changed since. */
	base: number;
	names: string[];
	concept: string;
	ties: string;
	notes: string;
}

const LIMITS = { concept: 2000, ties: 2000, notes: 10_000 } as const;

/** Shorten to fit a field, at the end of a sentence where there is one. */
export function fit(text: string, max: number): string {
	if (text.length <= max) return text;
	const cut = text.slice(0, max);
	const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'));
	return (end > max / 2 ? cut.slice(0, end + 1) : cut).trimEnd();
}

/** The character's words with the new ones after them. */
export function propose(doc: CharacterDoc, base: number, a: FlavorAnswer): Proposal {
	const join = (...parts: (string | undefined)[]) =>
		parts
			.map((p) => p?.trim())
			.filter(Boolean)
			.join('\n\n');
	const hooks = a.hooks.map((h) => h.trim()).filter(Boolean);
	return {
		base,
		names: [...new Set(a.names.map((n) => n.trim().slice(0, 120)))]
			.filter((n) => n && n !== doc.name)
			.slice(0, 3),
		concept: fit(join(doc.concept, a.looks, a.manner), LIMITS.concept),
		ties: fit(join(doc.ties, a.ties), LIMITS.ties),
		notes: fit(
			join(
				doc.notes,
				a.personality,
				a.history,
				hooks.length ? `Hooks:\n${hooks.map((h) => `- ${h}`).join('\n')}` : ''
			),
			LIMITS.notes
		)
	};
}

export async function writeFlavor(
	db: Db,
	user: SessionUser,
	id: string,
	wish: string,
	via?: Send
): Promise<Proposal> {
	const c = getCharacter(db, user, id);
	if (!canEdit(user, c)) throw new CharacterError(403, 'This character is not yours to change.');
	const answer = await ask(
		db,
		user,
		{
			purpose: 'flavor',
			system: systemFor(c.doc.kind, aiSettings(db)),
			prompt: promptFor(c.doc, wish),
			schema: Answer
		},
		via
	);
	return propose(c.doc, c.version, answer);
}

/** Keep what was written, as the user left it: a new version, under the same rules as any edit. */
export function saveWords(
	db: Db,
	user: SessionUser,
	id: string,
	base: number,
	words: { name: string; concept: string; ties: string; notes: string }
): void {
	const doc: CharacterDoc = { ...getCharacter(db, user, id).doc };
	doc.name = words.name.trim() || doc.name;
	for (const f of ['concept', 'ties', 'notes'] as const) {
		const text = words[f].replace(/\r\n/g, '\n').trim();
		if (text) doc[f] = text;
		else delete doc[f];
	}
	saveCharacter(db, user, id, base, doc);
}
