import { changeState } from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { CharacterError, versionDoc } from './characters.ts';
import { putSteps, sheetNow, takeSteps, type AddedSteps } from './communities.ts';
import type { Db } from './db.ts';
import { openFightOf, profileOf, stateOf, toSaved, writeState } from './play.ts';

/**
 * What one step of the calendar's history does outside the calendar, when time passes: the Wounds
 * and Fatigue of characters, the steps on community sheets, and the entry in the log. All of these
 * change in other ways too, so a step is turned round by the difference it made, and says so when
 * that is not simply how things were.
 */
export type OutsideKey = `body:${string}` | `sheet:${string}` | `log:${string}`;
export interface Body {
	wounds: number;
	fatigue: number;
	/** Incapacitated. */
	out: boolean;
}
/** A sheet before and after: the last step that stood, and then the steps that were added. */
export type SheetChange = { last: number } | AddedSteps;

export function outsideOf(key: string): { kind: 'body' | 'sheet' | 'log'; id: string } | undefined {
	const [kind, id] = key.split(':') as [string, string | undefined];
	return id && (kind === 'body' || kind === 'sheet' || kind === 'log') ? { kind, id } : undefined;
}
const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));

export class Outside {
	private readonly notes: string[] = [];
	private readonly db: Db;
	private readonly user: SessionUser | undefined;
	constructor(db: Db, user?: SessionUser) {
		this.db = db;
		this.user = user;
	}

	/** Someone taken off the roster may be brought back, so theirs changes too. */
	private person(id: string): { name: string; version: number } | undefined {
		return this.db
			.prepare(
				`SELECT c.name, MAX(v.version) AS version FROM characters c
				 JOIN character_versions v ON v.character_id = c.id WHERE c.id = ? GROUP BY c.id`
			)
			.get(id) as { name: string; version: number } | undefined;
	}

	/** Why this cannot be turned round now. `side` is how things should stand for it. */
	hindrance(key: OutsideKey, from: unknown, to: unknown, side: 'from' | 'to'): string | undefined {
		const { kind, id } = outsideOf(key)!;
		if (kind === 'body') {
			const who = this.person(id);
			return who && openFightOf(this.db, id)
				? `${who.name} is in a fight, which keeps track of Wounds and Fatigue. End the fight first`
				: undefined;
		}
		if (kind === 'log') return undefined;
		const sheet = sheetNow(this.db, id);
		if (!sheet)
			return side === 'to' ? undefined : 'A community sheet that it changed has been removed';
		if (sheet.waiting)
			return `${sheet.name}: a roll is waiting on the community sheet. Accept it or drop it first`;
		if (side === 'from')
			return sheet.last === (from as { last: number }).last
				? undefined
				: `${sheet.name}: the community sheet has changed since`;
		if (sheet.last > (to as AddedSteps).steps.at(-1)!.seq)
			return `${sheet.name}: the community sheet has gone on since. Undo there first, back to “${(to as AddedSteps).steps.at(-1)!.step.title}”`;
		return undefined;
	}

	change(key: OutsideKey, from: unknown, to: unknown): void {
		const { kind, id } = outsideOf(key)!;
		if (!this.user) throw new Error('Nobody is changing it.');
		if (kind === 'body') this.body(id, from as Body, to as Body);
		else if (kind === 'sheet') {
			if (!sheetNow(this.db, id)) return;
			if ('steps' in (to as SheetChange)) putSteps(this.db, this.user, id, to as AddedSteps);
			else takeSteps(this.db, id, from as AddedSteps);
		} else if (to === null)
			this.db
				.prepare('UPDATE log_entries SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL')
				.run(Date.now(), id);
		// It comes back unshared, as any entry does.
		else
			this.db
				.prepare(
					'UPDATE log_entries SET deleted_at = NULL, shared = 0 WHERE id = ? AND deleted_at IS NOT NULL'
				)
				.run(id);
	}

	private body(id: string, from: Body, to: Body): void {
		const who = this.person(id);
		if (!who) return;
		if (openFightOf(this.db, id))
			throw new CharacterError(
				409,
				`${who.name}: in a fight, which keeps track of Wounds and Fatigue. End the fight first.`
			);
		const profile = profileOf(versionDoc(this.db, id, who.version));
		const state = stateOf(this.db, id, profile);
		const wounds = clamp(state.wounds + to.wounds - from.wounds, profile.maxWounds);
		const fatigue = clamp(state.fatigue + to.fatigue - from.fatigue, 3);
		const as = state.wounds === from.wounds && state.fatigue === from.fatigue;
		// Down or up again only where it is this step that made the difference.
		const out = as && state.incapacitated === from.out ? to.out : state.incapacitated;
		const next = { ...changeState(state, { wounds, fatigue }, profile), incapacitated: out };
		writeState(this.db, this.user!, id, toSaved(next, profile));
		if (!as) this.notes.push(who.name);
	}

	done(): string | null {
		return this.notes.length
			? `Hurt, healed or rested otherwise since, so look at their Wounds and Fatigue: ${this.notes.join(', ')}`
			: null;
	}
}
