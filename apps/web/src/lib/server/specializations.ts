/**
 * Migration 5. The veterans were issued with Section 16's free specializations, which the GM ruled
 * out in December 2026: beyond the first of each skill they have two, for one Advance. This makes
 * a saved copy of the old build the new one. It is written out here, not read from today's
 * veterans, so that it does the same thing whenever it runs.
 */
const LONG = 'Long Gun, Self-loading';
const PISTOL = 'Pistol, Self-loading';
const MANUAL = 'Long Gun, Manual';
const SUPPORT = 'Support Weapons';

interface Correction {
	/** Each skill's specializations at creation as issued, and the one that stays. */
	creation: Record<string, [was: string[], keep: string]>;
	/** The Advance (from 1) that pays, the skills it raised, and what it buys instead. */
	advance: number;
	raised: string[];
	buys: [string, string];
}

const CORRECTIONS: Record<string, Correction> = {
	'don-wulf': {
		creation: {
			fighting: [['Unarmed', 'Short Blade'], 'Unarmed'],
			shooting: [[LONG, PISTOL, SUPPORT], LONG]
		},
		advance: 16,
		raised: ['battle'],
		buys: [PISTOL, SUPPORT]
	},
	'anathema-vice': {
		creation: {
			fighting: [['Unarmed', 'Short Blade'], 'Short Blade'],
			shooting: [[MANUAL, PISTOL, LONG], LONG]
		},
		advance: 16,
		raised: ['language', 'repair'],
		buys: [PISTOL, MANUAL]
	},
	'sven-gheit-martel': {
		creation: {
			fighting: [['Long Blade', 'Unarmed'], 'Long Blade'],
			shooting: [[LONG, PISTOL, SUPPORT], LONG]
		},
		advance: 16,
		raised: ['survival', 'thievery'],
		buys: [PISTOL, SUPPORT]
	},
	'waylon-hamrick': {
		creation: {
			piloting: [['Rotary', 'Drones'], 'Rotary'],
			repair: [['Engines', 'Weapons'], 'Engines'],
			shooting: [[LONG, PISTOL, SUPPORT], LONG]
		},
		advance: 16,
		raised: ['repair'],
		buys: [PISTOL, SUPPORT]
	},
	'lars-jorgenson': {
		creation: { shooting: [[LONG, MANUAL, PISTOL], LONG] },
		advance: 18,
		raised: ['athletics'],
		buys: [MANUAL, PISTOL]
	}
};

type Raise = string | { id: string };
interface SavedDoc {
	build?: {
		mode?: string;
		creation?: { skills?: { id: string; specializations?: string[] }[] };
		advances?: { skills?: Raise[] }[];
	};
}

const same = (a: string[] | undefined, b: string[]) =>
	JSON.stringify(a ?? []) === JSON.stringify(b);

/**
 * The corrected document, or undefined when the copy is not as issued. That one is left for the GM:
 * the rules check says what it owes.
 */
export function correctSpecializations(veteran: string, saved: unknown): SavedDoc | undefined {
	const fix = CORRECTIONS[veteran];
	const doc = structuredClone(saved) as SavedDoc;
	const { creation, advances, mode } = doc.build ?? {};
	if (!fix || mode !== 'ledger' || !creation?.skills || !advances) return undefined;

	const raised = advances[fix.advance - 1]?.skills?.map((r) => (typeof r === 'string' ? r : r.id));
	if (!same(raised, fix.raised)) return undefined;
	for (const [id, [was, keep]] of Object.entries(fix.creation)) {
		const skill = creation.skills.find((s) => s.id === id);
		if (!skill || !same(skill.specializations, was)) return undefined;
		skill.specializations = [keep];
	}
	advances[fix.advance - 1] = {
		skills: fix.buys.map((specialization) => ({ id: 'shooting', specialization }))
	};
	return doc;
}
