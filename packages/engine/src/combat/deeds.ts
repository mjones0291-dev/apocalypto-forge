/**
 * What players are told of attacks and rolls. It is made from the dice and from what shows on
 * people afterwards, and never from the words of a step, which are the GM's: a foe's weapon, the
 * numbers it is hit on and the Wounds it takes would tell what it is. Whoever was hidden when it
 * was done stays so in the telling, even if they are shown later.
 */
import type { StepBody } from './fight.ts';
import type { AttackMatter, CheckMatter, Matter, Purpose, Shot } from './matter.ts';
import { nameOf, seen, type SeenCombatant } from './seen.ts';
import { combatantOf, fighterOf, list, type Combatant, type Fight } from './table.ts';

/** One attack or roll, from its first dice until it leaves the table. */
export interface Deed {
	round: number;
	as: 'attack' | 'finish' | Purpose;
	by: string[];
	/** Whom it was done to, where the matter does not say. */
	to: string[];
	matter: Matter | null;
	/** Still on the table. */
	live: boolean;
	/** A power's name, for one of the players' own. */
	power?: string;
	/** Everyone in it, as they were when they came into it. */
	who: Record<string, { name: string; pc: boolean; shown: boolean }>;
	marks: Record<string, Mark>;
}
/** What showed on someone afterwards and had not before, or the other way about. */
interface Mark {
	now: string[];
	over: string[];
	wounds: number;
}

export interface SeenOutcome {
	name: string;
	mine: boolean;
	/** What has come of it so far; empty when nothing shows. */
	text: string;
	/** A hit whose damage is still being worked out. */
	open: boolean;
}
export interface SeenDeed {
	round: number;
	text: string;
	/** It was done to the viewer's own. */
	atMine: boolean;
	to: SeenOutcome[];
}

// ---- gathering --------------------------------------------------------------------

const partiesOf = (d: Deed): string[] => {
	const m = d.matter;
	if (!m) return [...d.by, ...d.to];
	if (m.kind === 'attack') return [...d.by, ...targetsOf(m)];
	return [...d.by, ...(m.to ? [m.to] : []), ...(m.for ?? [])];
};
const targetsOf = (m: AttackMatter): string[] => [
	...new Set([...(m.area ? [m.area.aim.to] : []), ...m.shots.map((s) => s.to)])
];

const DOWN = 'down';
const shows = (x: SeenCombatant) =>
	x.down && !x.signs.some((s) => s === 'Dead' || s === 'Incapacitated')
		? [DOWN, ...x.signs]
		: x.signs;

function mark(old: Mark | undefined, was: Combatant, is: Combatant): Mark {
	const [a, b] = [seen(was, false), seen(is, false)];
	const [before, after] = [shows(a), shows(b)];
	const had = old ?? { now: [], over: [], wounds: 0 };
	const come = after.filter((s) => !before.includes(s));
	const gone = before.filter((s) => !after.includes(s));
	return {
		now: [
			...had.now.filter((s) => !gone.includes(s)),
			...come.filter((s) => !had.over.includes(s))
		],
		over: [
			...had.over.filter((s) => !come.includes(s)),
			...gone.filter((s) => !had.now.includes(s))
		],
		wounds: had.wounds + (b.wounds ?? 0) - (a.wounds ?? 0)
	};
}

/** Whom this step did what it had to do to: a step may change others for reasons of its own. */
function settledNow(was: Matter | null, is: Matter, parties: string[]): string[] {
	if (is.kind === 'check')
		return is.done !== undefined && (was?.kind !== 'check' || was.done === undefined)
			? parties
			: [];
	const old = was?.kind === 'attack' ? was.shots : [];
	// Those a template or suppressive fire has just caught have not been seen before.
	return is.shots.filter((s, i) => (was && !old[i]) || (s.done && !old[i]?.done)).map((s) => s.to);
}

/** The account after one more step. Only what is done while players can follow is told. */
export function follow(
	deeds: readonly Deed[],
	before: Fight,
	step: StepBody,
	after: Fight
): Deed[] {
	const kept = step.type === 'deal' ? deeds.filter((d) => d.round >= after.round - 1) : [...deeds];
	const last = kept.at(-1);
	const close = () => (last?.live ? [...kept.slice(0, -1), { ...last, live: false }] : kept);
	if (!before.shared) return close();
	if (step.type !== 'act') return after.matter ? kept : close();

	if (step.finished) {
		const { by, to } = step.finished;
		return [
			...close(),
			meet({ ...begun(after, 'finish'), by: [by], to: [to], live: false }, before, after, [to])
		];
	}
	const m = step.matter;
	if (!m) return close();
	if (step.begins) {
		const d = begun(after, m.kind === 'attack' ? 'attack' : m.as);
		const by = m.kind === 'attack' ? m.rolls.map((r) => r.by) : m.rolls.flatMap((r) => r.who);
		const power = m.cast && powerOf(before, m);
		return [
			...close(),
			meet(
				{ ...d, by: [...new Set(by)], matter: m, ...(power ? { power } : {}) },
				before,
				after,
				[]
			)
		];
	}
	if (!last?.live) return kept;
	const next = { ...last, matter: m };
	return [
		...kept.slice(0, -1),
		meet(next, before, after, settledNow(last.matter, m, partiesOf(next)))
	];
}

const begun = (f: Fight, as: Deed['as']): Deed => ({
	round: f.round,
	as,
	by: [],
	to: [],
	matter: null,
	live: true,
	who: {},
	marks: {}
});

function powerOf(f: Fight, m: Matter): string | undefined {
	if (m.kind === 'attack') return m.arm.name;
	const x = fighterOf(f, combatantOf(f, m.cast!.by));
	return x.caster?.powers.find((p) => p.id === m.cast!.power)?.name;
}

/** Take down whoever has come into it, and what has changed on those it was settled for. */
function meet(d: Deed, before: Fight, after: Fight, settled: string[]): Deed {
	const find = (f: Fight, id: string) => f.combatants.find((c) => c.id === id);
	const who = { ...d.who };
	for (const id of partiesOf(d)) {
		const c = find(before, id);
		if (c && !who[id]) who[id] = { name: nameOf(c), pc: c.profile.kind === 'pc', shown: c.shown };
	}
	const marks = { ...d.marks };
	for (const id of new Set(settled)) {
		const [was, is] = [find(before, id), find(after, id)];
		if (was && is) marks[id] = mark(marks[id], was, is);
	}
	return { ...d, who, marks };
}

// ---- telling ----------------------------------------------------------------------

const some = (names: string[]) =>
	names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : list(names);

/** Rolls that are told, and in what words. The rest, a plain Trait roll above all, may be secret. */
const ON_SELF: Partial<Record<Deed['as'], string>> = {
	unshake: 'tried to shake it off',
	unstun: 'tried to recover from being Stunned',
	stun: 'resisted being Stunned',
	free: 'tried to break free',
	footing: 'tried to stay standing',
	grip: 'tried to keep hold of a weapon',
	fumble: 'tried to keep hold of a weapon',
	stumble: 'tried to stay standing',
	unjam: 'tried to clear a jam'
};
/** Told of player characters alone: that a foe rolls these gives away what it is, or that it lives. */
const HEROES_ONLY: Partial<Record<Deed['as'], string>> = {
	bleeding: 'fought for life, Bleeding Out',
	incapacitated: 'was brought down',
	fear: 'faced the Fear',
	regenerate: 'tried to regenerate',
	load: 'tried to reload on the run',
	patch: 'made a Hasty Repair'
};
const ON_ANOTHER: Partial<Record<Deed['as'], string>> = {
	test: 'made a Test against',
	grapple: 'grappled with',
	crush: 'crushed',
	push: 'tried to push',
	heal: 'treated',
	finish: 'finished off'
};

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function markText(m: Mark | undefined): string[] {
	if (!m) return [];
	return [
		...(m.wounds > 0 ? [count(m.wounds, 'Wound')] : []),
		...(m.wounds < 0 ? [`${count(-m.wounds, 'Wound')} healed`] : []),
		...(m.now.length ? [m.now.join(', ')] : []),
		...m.over.map((s) => (s === DOWN ? 'up again' : `no longer ${s}`))
	];
}

/** "3 hits of 5, 1 with a raise"; "missed"; "hit with a raise". */
function shotsText(shots: Shot[]): string {
	const pinned = shots.filter((s) => s.done === 'Distracted' && !s.damage).length;
	const rest = shots.filter((s) => s.done !== 'Distracted' || s.damage);
	if (!rest.length) return pinned ? 'under fire' : '';
	if (rest.every((s) => s.evaded)) return 'got clear';
	const hits = rest.filter((s) => s.raises >= 0 && s.done !== 'let go');
	const raised = hits.filter((s) => s.raises > 0).length;
	if (!hits.length) return 'missed';
	if (rest.length === 1) return raised ? 'hit with a raise' : 'hit';
	return `${count(hits.length, 'hit')} of ${rest.length}${raised ? `, ${raised} with a raise` : ''}`;
}

function attackText(m: AttackMatter, d: Deed, id: string, party: boolean): string {
	const shots = m.shots.filter((s) => s.to === id);
	const { pc } = d.who[id]!;
	const hits = shots.filter((s) => s.raises >= 0 && !s.evaded && s.done !== 'let go');
	const waiting = d.live ? hits.filter((s) => !s.done && s.damage) : [];
	const soaked = pc ? hits.reduce((n, s) => n + (s.soak?.removed ?? 0), 0) : 0;
	const marks = markText(d.marks[id]);
	// That a hit did a foe no harm is not said: its Wounds may be the GM's to know.
	const harmless =
		pc && !marks.length && !soaked && hits.length > 0 && hits.every((s) => s.done && s.damage);
	const wide = m.area && !m.area.caught && m.area.aim.raises < 0 && m.area.aim.to === id;
	return [
		wide ? 'off the mark' : shotsText(shots),
		...(party && waiting.length
			? [`${list(waiting.map((s) => `${s.damage!.total}`))} damage`]
			: []),
		...(soaked ? [`Soaked ${soaked}`] : []),
		...marks,
		...(harmless ? ['no harm'] : [])
	]
		.filter(Boolean)
		.join('; ');
}

function rollResult(m: CheckMatter, id: string): string {
	const r = m.rolls.find((x) => x.who.includes(id));
	if (!r) return '';
	return r.raises < 0 ? 'failed' : r.raises > 0 ? 'success with a raise' : 'success';
}

/** What was done, in words, or nothing when it is not for players. */
function tell(d: Deed, visible: (id: string) => boolean, name: (id: string) => string) {
	const m = d.matter;
	const by = d.by.filter(visible);
	const unseen = by.length < d.by.length;
	const heroes = !unseen && by.every((id) => d.who[id]!.pc);
	const actors = by.length
		? some([...by.map(name), ...(unseen ? ['someone unseen'] : [])])
		: 'Someone unseen';
	const say = (verb: string, to: string[], after = '') =>
		`${actors} ${verb}${to.length ? ` ${some(to.map(name))}` : ''}${after}`;

	if (d.as === 'attack' && m?.kind === 'attack') {
		const caught = m.area?.caught ? [...new Set(m.shots.map((s) => s.to))] : [];
		const to = (caught.some(visible) ? caught : targetsOf(m)).filter(visible);
		if (!to.length) return undefined;
		const arm = heroes ? m.arm.name : undefined;
		if (d.power && heroes) return { text: say(`used ${d.power} on`, to), to };
		const verb = m.options.suppress
			? 'laid down fire at'
			: m.arm.skill === 'shooting'
				? 'shot at'
				: 'attacked';
		return { text: say(verb, to, arm ? ` with ${arm}` : ''), to };
	}
	if (d.as === 'cast' && m?.kind === 'check') {
		const to = (m.for ?? []).filter(visible);
		if (unseen || (!to.length && (m.for?.length || !heroes))) return undefined;
		const verb = heroes ? `cast ${d.power ?? 'a power'}` : 'used a power';
		return { text: say(to.length ? `${verb} on` : verb, to), to: [...new Set([...by, ...to])] };
	}
	if (d.as === 'support' && m?.kind === 'check') {
		const to = (m.for ?? []).filter(visible);
		if (!by.length || !to.length) return undefined;
		return { text: say('gave Support to', to), to: by };
	}
	const another = ON_ANOTHER[d.as];
	if (another) {
		const target = d.to[0] ?? (m?.kind === 'check' ? m.to : m?.shots[0]?.to);
		if (!target || !visible(target) || (unseen && d.as === 'heal')) return undefined;
		return { text: say(another, [target]), to: [...new Set([...by, target])] };
	}
	const verb = ON_SELF[d.as] ?? HEROES_ONLY[d.as];
	const own = HEROES_ONLY[d.as] ? by.filter((id) => d.who[id]!.pc) : by;
	if (!verb || !own.length) return undefined;
	return { text: `${some(own.map(name))} ${verb}`, to: own };
}

const MOST = 30;
/** The account for someone whose characters these are, the newest first. */
export function seenDeeds(
	f: Fight,
	deeds: readonly Deed[],
	isMine: (c: Combatant) => boolean,
	/** The rest of the party, of whom as much is told. */
	isFellow: (c: Combatant) => boolean
): SeenDeed[] {
	const own = new Set(f.combatants.filter(isMine).map((c) => c.id));
	const party = new Set(f.combatants.filter((c) => isMine(c) || isFellow(c)).map((c) => c.id));
	const out: SeenDeed[] = [];
	for (const d of deeds.toReversed()) {
		if (out.length >= MOST) break;
		const visible = (id: string) => own.has(id) || Boolean(d.who[id]?.shown);
		// As they are known now, or were when they left.
		const name = (id: string) => {
			const c = f.combatants.find((x) => x.id === id);
			return c ? nameOf(c) : d.who[id]!.name;
		};
		const told = tell(d, visible, name);
		if (!told) continue;
		const m = d.matter;
		out.push({
			round: d.round,
			text: told.text[0]!.toUpperCase() + told.text.slice(1),
			atMine: told.to.some((id) => own.has(id) && !d.by.includes(id)),
			to: told.to.map((id) => ({
				name: name(id),
				mine: own.has(id),
				text:
					m?.kind === 'attack'
						? attackText(m, d, id, party.has(id))
						: [m ? rollResult(m, id) : '', ...markText(d.marks[id])].filter(Boolean).join('; '),
				open:
					d.live &&
					m?.kind === 'attack' &&
					m.shots.some((s) => s.to === id && s.raises >= 0 && !s.evaded && !s.done)
			}))
		});
	}
	return out;
}
