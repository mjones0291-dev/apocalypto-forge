/**
 * Everything that comes due on a sheet over a stretch of days, worked through in order on a copy
 * of it, so that each roll is made on what those before it left. The GM can answer, type over or
 * leave out any of it, and nothing touches the sheet until the steps are taken.
 */
import type { Due } from '../calendar/passing.ts';
import { byHand } from './hand.ts';
import {
	acceptDraft,
	amendDraft,
	beginDraft,
	outcomeOfDraft,
	type Amendment,
	type CommunityChance,
	type CommunityDraft,
	type DraftKind,
	type Outcome
} from './month.ts';
import {
	applyChange,
	applyCommunityStep,
	CommunityError,
	dieNow,
	MEASURES,
	type Community,
	type CommunityStep
} from './state.ts';

/** What is kept of each thing, by its key. */
export interface ChainSaved {
	/** Left out by the GM, or taken although it is left out to begin with. */
	on?: boolean;
	draft?: CommunityDraft;
}
export interface ChainItem {
	key: string;
	date: string;
	kind: 'month' | DraftKind;
	title: string;
	on: boolean;
	/** All but the beginning of a month. */
	draft?: CommunityDraft;
	outcome?: Outcome;
}
export interface Chain {
	items: ChainItem[];
	/** What to keep: each with every die it needs, and what is no longer due in case it is again. */
	saved: Record<string, ChainSaved>;
	/** The sheet as it will be. */
	after: Community;
	/** What is still to be answered. */
	open: string[];
	steps: CommunityStep[];
}

/** A die is thrown again only when the sheet by now rolls another kind of die. */
function fitting(c: Community, draft: CommunityDraft): CommunityDraft {
	const next = structuredClone(draft);
	for (const m of MEASURES)
		if (next.dice[m] && next.dice[m].sides !== dieNow(c, m)) {
			delete next.dice[m];
			next.again = [];
		}
	return next;
}

export function runChain(
	start: Community,
	dues: readonly Due[],
	kept: Readonly<Record<string, ChainSaved>>,
	chance?: CommunityChance,
	amend?: { key: string; amendment: Amendment }
): Chain {
	let now = start;
	const out: Omit<Chain, 'after'> = { items: [], saved: { ...kept }, open: [], steps: [] };

	const take = (step: CommunityStep) => {
		now = applyCommunityStep(now, step);
		out.steps.push(step);
	};
	const roll = (date: string, kind: DraftKind, usual = true, answers = {}) => {
		const key = `${kind}:${date}`;
		// Hunger on the day a month begins is rolled for once.
		if (out.items.some((i) => i.key === key)) return;
		const had = kept[key];
		const on = had?.on ?? usual;
		const begin = () => {
			if (!chance) throw new CommunityError('Those dice have not been rolled yet.');
			const fresh = beginDraft(now, kind, chance);
			return amendDraft(now, fresh, { answers }, chance);
		};
		let draft = had?.draft ? fitting(now, had.draft) : begin();
		if (had?.draft && chance) {
			if (amend?.key === key) draft = amendDraft(now, draft, amend.amendment, chance);
			else
				try {
					draft = amendDraft(now, draft, {}, chance);
				} catch (err) {
					// What came before it has changed so much that it has to begin again.
					if (!(err instanceof CommunityError)) throw err;
					draft = begin();
				}
		}
		const outcome = outcomeOfDraft(now, draft);
		out.saved[key] = { ...(had?.on === undefined ? {} : { on: had.on }), draft };
		out.items.push({ key, date, kind, title: outcome.title, on, draft, outcome });
		if (!on) return;
		if (outcome.open.length) {
			out.open.push(`${outcome.title}: ${outcome.open.join('; ')}`);
			now = outcome.changes.reduce(applyChange, now);
		} else take(acceptDraft(now, draft));
	};

	for (const due of dues) {
		const { date } = due;
		if (due.kind === 'weeks') {
			const before = now.weeksOut;
			roll(date, 'weeks', true, { weeks: due.weeks, winter: due.winter });
			// Hunger is rolled for when the stores first run out, and with each month after that.
			if (!before && now.weeksOut) roll(date, 'famine');
		} else if (due.kind === 'restock') {
			roll(date, 'restock', !due.done);
		} else {
			const key = `month:${date}`;
			const begun = now.months.at(-1)?.label === due.label;
			const on = begun || (kept[key]?.on ?? true);
			if (!begun) {
				out.items.push({ key, date, kind: 'month', title: due.label, on });
				if (on) take(byHand(now, { do: 'month', label: due.label }));
			}
			if (!on) continue;
			const month = now.months.at(-1)!;
			if (!month.trade) roll(date, 'trade');
			if (!month.growth) roll(date, 'growth');
			if (!month.card) roll(date, 'card');
			if (now.works.some((w) => w.feeds)) roll(date, 'labor');
			if (now.food === 0 && now.weeksOut) roll(date, 'famine');
		}
	}
	return { ...out, after: now };
}
