/** A fight told in short once it is over: who was in it, who fell and what was fired. */
import { apply, type Step } from './fight.ts';
import { nameOf } from './seen.ts';
import { roundsOf } from './state.ts';
import { emptyFight, SIDE_NAMES, type Combatant, type Side } from './table.ts';

export interface FightRecord {
	/** Player characters in it, by their sheets. */
	pcs: string[];
	/** What players were shown of it, in the names they know; for anyone to read. */
	known: string;
	/** All of it, for the GM. */
	lines: string[];
}

const list = (words: string[]) =>
	words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? '');
/** "Covenant regular × 4, Covenant sergeant" */
function counted(names: string[]): string {
	const n = new Map<string, number>();
	for (const name of names) n.set(name, (n.get(name) ?? 0) + 1);
	return [...n].map(([name, count]) => (count > 1 ? `${name} × ${count}` : name)).join(', ');
}

export function fightRecord(steps: Step[]): FightRecord {
	/** As each came, and as each was last: some leave before the end. */
	const first = new Map<string, Combatant>();
	const last = new Map<string, Combatant>();
	let f = emptyFight();
	let shared = false;
	for (const step of steps) {
		f = apply(f, step);
		shared ||= f.shared;
		// Ending a fight clears away some of what it did.
		if (f.ended) break;
		for (const c of f.combatants) {
			if (!first.has(c.id)) first.set(c.id, c);
			last.set(c.id, c);
		}
	}
	const all = [...last.values()];
	const fell = all.filter((c) => c.state.dead || c.state.incapacitated);
	const names = (who: Combatant[]) => counted(who.map((c) => c.profile.name));

	const spent = all.flatMap((c) => {
		// Only those whose rounds are kept count for anything after the fight.
		if (!c.keep) return [];
		const came = first.get(c.id)!;
		const left = new Map(roundsOf(c.state, c.profile).map((r) => [r.kind, r.total]));
		const used = roundsOf(came.state, came.profile).flatMap((r) => {
			const n = r.total - (left.get(r.kind) ?? 0);
			return n > 0 ? [`${n} ${n === 1 ? 'round' : 'rounds'} of ${r.kind}`] : [];
		});
		return used.length ? [`${c.profile.name}, ${list(used)}`] : [];
	});

	const pcs = all.filter((c) => c.profile.kind === 'pc');
	// Nobody is named to players here who was not shown to them in the fight.
	const seen = all.filter((c) => c.profile.kind === 'pc' || (shared && c.shown));
	const others = seen.filter((c) => c.profile.kind !== 'pc');
	const downed = seen.filter((c) => fell.includes(c));
	return {
		pcs: [...new Set(pcs.map((c) => c.characterId))],
		known: [
			pcs.length ? `${list(pcs.map((c) => c.profile.name))} fought.` : '',
			others.length ? `Against or beside them: ${counted(others.map(nameOf))}.` : '',
			downed.length ? `Down at the end: ${counted(downed.map(nameOf))}.` : ''
		]
			.filter(Boolean)
			.join('\n'),
		lines: [
			...(['heroes', 'foes', 'others'] satisfies Side[]).flatMap((side) => {
				const who = all.filter((c) => c.side === side);
				return who.length ? [`${SIDE_NAMES[side]}: ${names(who)}.`] : [];
			}),
			fell.length
				? `Dead or Incapacitated: ${names(fell)}.`
				: 'Nobody was killed or Incapacitated.',
			`Rounds fought: ${f.round}.`,
			...(spent.length ? [`Ammunition spent: ${spent.join('; ')}.`] : [])
		]
	};
}
