import { changeState } from '@sw-char/engine';
import type { SessionUser } from './auth.ts';
import { CharacterError, versionDoc } from './characters.ts';
import type { DayRoll } from './day-roll.ts';
import type { Db } from './db.ts';
import { openFightOf, profileOf, stateOf, toSaved, writeState } from './play.ts';

/**
 * The Fatigue that the days' Vigor rolls give and take back. Every change is written down in
 * order, so that undoing a step turns round just what that step did. Someone whose Fatigue has
 * gone down since, other than through the calendar, has slept that level off: it is no longer
 * theirs to lose, or to have back, and their Fatigue is left as it is.
 */
interface Beat {
	id: number;
	step_id: number;
	date: string;
	character_id: string;
	was: number;
	now: number;
	/** Incapacitated before and after. */
	was_out: number;
	now_out: number;
}
const beatsOf = (db: Db, character: string) =>
	db
		.prepare('SELECT * FROM calendar_fatigue WHERE character_id = ? ORDER BY id')
		.all(character) as unknown as Beat[];

function rested(beats: Beat[], beat: Beat, fatigue: number): boolean {
	let at = beat.now;
	for (const b of beats.filter((x) => x.id > beat.id)) {
		if (b.was < at) return true;
		at = b.now;
	}
	return fatigue < at;
}

/** Changes Fatigue for one step of the history, and gathers whom it could not or need not touch. */
export class Tiring {
	private readonly busy = new Set<string>();
	private readonly left = new Set<string>();
	private readonly db: Db;
	private readonly user: SessionUser;
	private readonly step: number;
	constructor(db: Db, user: SessionUser, step: number) {
		this.db = db;
		this.user = user;
		this.step = step;
	}

	/** One level more or less. `back` is the change that this turns round. */
	private shift(date: string, id: string, by: 1 | -1, back?: Beat): void {
		// Someone taken off the roster may be brought back, so theirs changes too.
		const row = this.db
			.prepare(
				`SELECT c.name, MAX(v.version) AS version FROM characters c
				 JOIN character_versions v ON v.character_id = c.id WHERE c.id = ? GROUP BY c.id`
			)
			.get(id) as { name: string; version: number } | undefined;
		if (!row) return;
		const profile = profileOf(versionDoc(this.db, id, row.version));
		const state = stateOf(this.db, id, profile);
		const beats = beatsOf(this.db, id);
		const gone = back !== undefined && rested(beats, back, state.fatigue);
		if (!gone && openFightOf(this.db, id)) {
			this.busy.add(row.name);
			return;
		}
		let { fatigue, incapacitated: out } = state;
		if (gone) this.left.add(row.name);
		else {
			fatigue = Math.min(3, Math.max(0, fatigue + by));
			// The third level Incapacitates; not where it is given back to someone up in spite of it.
			if (fatigue === 3 && state.fatigue < 3) out ||= !(back?.was === 3 && !back.was_out);
			if (fatigue < 3 && state.fatigue === 3) {
				// What brought them down was a level from here, so they are up again without it.
				const fell = beats.findLast((b) => b.now === 3 && b.was < 3);
				if (fell && !fell.was_out && fell.now_out && !rested(beats, fell, state.fatigue))
					out = false;
			}
			const next = { ...changeState(state, { fatigue }, profile), incapacitated: out };
			writeState(this.db, this.user, id, toSaved(next, profile));
		}
		this.db
			.prepare(
				`INSERT INTO calendar_fatigue (step_id, date, character_id, was, now, was_out, now_out)
				 VALUES (?, ?, ?, ?, ?, ?, ?)`
			)
			.run(this.step, date, id, state.fatigue, fatigue, state.incapacitated ? 1 : 0, out ? 1 : 0);
	}
	private reverse(b: Beat): void {
		if (b.now !== b.was) this.shift(b.date, b.character_id, b.now > b.was ? -1 : 1, b);
	}

	/** A day's roll is accepted, or deleted, by this step; what it has turned round already is left. */
	change(date: string, from: DayRoll | null, to: DayRoll | null): void {
		const given = (r: DayRoll | null) =>
			new Set((r?.people ?? []).filter((p) => p.gave).map((p) => p.id));
		const [had, has] = [given(from), given(to)];
		const mine = this.db.prepare(
			'SELECT 1 FROM calendar_fatigue WHERE step_id = ? AND date = ? AND character_id = ?'
		);
		for (const id of new Set([...had, ...has]))
			if (mine.get(this.step, date, id)) {
				had.delete(id);
				has.delete(id);
			}
		for (const id of has) if (!had.has(id)) this.shift(date, id, 1);
		for (const id of had) {
			if (has.has(id)) continue;
			const last = beatsOf(this.db, id).findLast((b) => b.date === date);
			if (last && last.now > last.was) this.reverse(last);
		}
	}
	/** The step is undone, or done again: whatever it did last is turned round, the last first. */
	back(undo: boolean): void {
		// Where it only found someone rested there is nothing to turn round, and if it is done again
		// it has to look again: the rest may have been undone too.
		if (undo)
			this.db
				.prepare(
					`DELETE FROM calendar_fatigue WHERE step_id = :step AND NOT EXISTS (
						SELECT 1 FROM calendar_fatigue x WHERE x.step_id = :step AND x.was <> x.now
						AND x.date = calendar_fatigue.date AND x.character_id = calendar_fatigue.character_id
					 )`
				)
				.run({ step: this.step });
		const mine = this.db
			.prepare(
				`SELECT * FROM calendar_fatigue WHERE id IN (
					SELECT MAX(id) FROM calendar_fatigue WHERE step_id = ? GROUP BY date, character_id
				 ) ORDER BY id DESC`
			)
			.all(this.step) as unknown as Beat[];
		for (const b of mine) this.reverse(b);
	}
	/** Refuses it all when a fight keeps someone's Fatigue; else says whose was left as it is. */
	done(): string | null {
		if (this.busy.size)
			throw new CharacterError(
				409,
				`${[...this.busy].join(' and ')}: in a fight, which keeps track of Fatigue. End the fight first.`
			);
		return this.left.size
			? `Rested since, so Fatigue was left as it is: ${[...this.left].join(', ')}`
			: null;
	}
}
