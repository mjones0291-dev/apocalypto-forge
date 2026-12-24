/**
 * Random characters. Every choice is made by weight and then tried with the checks `evaluate`
 * runs, on a copy; one that draws an error, a warning or a need for the GM's leave is passed over.
 * What comes out is therefore a finished, legal character, and the same seed gives it again.
 *
 * Advances are chosen in order and never depend on how many there will be, so the same seed at a
 * higher level is the same character, further on.
 */
import { ATTRIBUTE_IDS, type AttributeId, type RankId } from '@sw-char/data';
import {
	isPerson,
	type Archetype,
	type Archetypes,
	type Loadout,
	type PersonArchetype,
	type Pool,
	type ProfileArchetype,
	type Squad
} from './archetype.ts';
import {
	CharacterDoc,
	type Advance,
	type ArmorRef,
	type EdgeEntry,
	type HindranceEntry,
	type SkillEntry
} from './character.ts';
import { creationBudget } from './creation.ts';
import { coreSkills } from './derive.ts';
import { rankForAdvances, rankIndex, stepsAboveD4, type Die } from './dice.ts';
import {
	Checker,
	edgeState,
	replay,
	Report,
	sheetState,
	takeAdvance,
	type Tracker
} from './evaluate.ts';
import { StepOptions } from './options.ts';
import type { ResolvedProfile } from './profile.ts';
import { Chance, formatSeed, parseSeed, type Seed } from './random.ts';
import type { Rules } from './rules.ts';
import { checkRequirement, cloneState, collectMods, knownPowers, type State } from './state.ts';

export type Sex = 'woman' | 'man';
export type AgeBand = 'young' | 'adult' | 'older';

export interface GenerateOptions {
	/** Advances in all. A Section 24 profile never has fewer than it is printed with. */
	advances?: number;
	kind?: 'pc' | 'npc';
	wildCard?: boolean;
	sex?: Sex;
	age?: AgeBand;
	name?: string;
}

export interface Generated {
	doc: CharacterDoc;
	/** The seed that makes this character again, with the same archetype and options. */
	seed: string;
}

export interface GeneratorData {
	rules: Rules;
	archetypes: Archetypes;
	/** The bestiary: only each profile's id and finished sheet matter here. */
	profiles: Pick<ResolvedProfile, 'id' | 'doc'>[];
}

type SkillRaise = Extract<Advance, { skills: unknown }>['skills'][number];

const AGES: Record<AgeBand, [number, number]> = {
	young: [0, 24],
	adult: [25, 44],
	older: [45, 200]
};

/** An archetype's own weights over those of its pools; the heaviest pool counts. */
function merged(a: Archetype, data: GeneratorData): Pool {
	const out: Pool = { attributes: {}, skills: {}, hindrances: {}, edges: {} };
	const weight = (x: number | { weight: number } | undefined) =>
		typeof x === 'object' ? x.weight : (x ?? 0);
	for (const id of a.pools) {
		const pool = data.archetypes.pools[id];
		if (!pool) throw new Error(`Archetype "${a.id}" draws on no pool "${id}".`);
		for (const part of ['attributes', 'skills', 'hindrances', 'edges'] as const) {
			const into = out[part] as Record<string, number | { weight: number }>;
			for (const [k, v] of Object.entries(pool[part])) if (weight(v) > weight(into[k])) into[k] = v;
		}
	}
	Object.assign(out.attributes, a.attributes);
	Object.assign(out.skills, a.skills);
	Object.assign(out.edges, a.edges);
	if (isPerson(a)) Object.assign(out.hindrances, a.hindrances);
	return out;
}

/** How high a skill of this weight goes before the others have caught up. */
const skillCap = (weight: number): number =>
	weight >= 5 ? 12 : weight >= 4 ? 10 : weight >= 2 ? 8 : 6;

/** The character as it is being made, and the choices it leans to. */
class Maker {
	readonly pool: Pool;
	state!: State;
	tracker: Tracker = { attributeRanks: new Map(), lastAttribute: -1 };
	/** The Edges this one would like, the dearest first. */
	wanted: string[] = [];

	constructor(
		readonly a: Archetype,
		readonly chance: Chance,
		readonly data: GeneratorData,
		readonly base: CharacterDoc,
		readonly loadout: Loadout | undefined
	) {
		this.pool = merged(a, data);
	}

	get rules(): Rules {
		return this.data.rules;
	}

	private check(): { check: Checker; clean: () => boolean } {
		const report = new Report();
		return {
			check: new Checker(this.rules, report),
			clean: () => report.issues.every((i) => i.severity === 'info')
		};
	}

	/** Two things the archetype file sets apart, one of them already here. */
	clash(ref: string): boolean {
		const has = (r: string) => {
			const [kind, id] = r.split(':');
			return kind === 'hindrance'
				? this.state.hindrances.some((h) => h.id === id)
				: this.state.edges.some((e) => e.id === id);
		};
		return this.data.archetypes.apart.some(
			([x, y]) => (x === ref && has(y)) || (y === ref && has(x))
		);
	}

	// ---- Edges --------------------------------------------------------------------

	/** The Edge filled in: what it names, and the powers it brings. Undefined when it cannot be. */
	private entry(id: string, rank: RankId, n: number): EdgeEntry[] {
		const item = this.rules.get('edge', id);
		if (!item) return [];
		const pick = this.pool.edges[id];
		const own = typeof pick === 'object' ? pick.choices : undefined;
		let choices: (string | undefined)[] = [undefined];
		if (item.takes === 'arcane-background')
			choices = isPerson(this.a) && this.a.arcane ? [this.a.arcane] : [];
		else if (own) choices = [...own];
		else if (item.takes === 'text') return [];
		else if (item.takes === 'power') choices = knownPowers(this.state);
		else if (item.takes) {
			// The Trait this one is best at, by the archetype's own lights.
			const skills = [...this.state.skills.keys()];
			choices = (item.takes === 'trait' ? [...ATTRIBUTE_IDS, ...skills] : skills).sort(
				(x, y) => this.leaning(y) - this.leaning(x)
			);
		}
		if (own || item.takes === 'power') choices = this.chance.order(choices.map((c) => [c, 1]));
		return choices.map((choice) => {
			const entry: EdgeEntry = { id, ...(choice ? { choice } : {}) };
			const step = new StepOptions(
				{ n, rank, state: this.state, tracker: this.tracker },
				this.base,
				this.rules
			);
			const slots = step.powerSlots(entry);
			return slots ? { ...entry, powers: this.powers(step, entry, slots) } : entry;
		});
	}

	private leaning(trait: string): number {
		return this.pool.skills[trait] ?? (this.pool.attributes[trait as AttributeId] ?? 0) / 2;
	}

	private powers(step: StepOptions, entry: EdgeEntry, slots: number): string[] {
		const open = step
			.powers(entry)
			.filter((o) => o.status === 'ok')
			.map((o) => o.id);
		const ab = entry.choice ? this.rules.get('arcane-background', entry.choice) : undefined;
		const required = (ab?.requiredPowers ?? []).filter((p) => open.includes(p));
		const rest = open.filter((p) => !required.includes(p));
		const listed = this.chance.order(rest.map((p) => [p, this.a.powers[p] ?? 0]));
		const others = this.chance.order(
			rest.map((p) => [p, this.a.powers[p] === undefined ? 1 : 0] as const)
		);
		return [...required, ...listed, ...others].slice(0, slots);
	}

	/** Take an Edge at creation. */
	creationEdge(id: string): EdgeEntry | undefined {
		if (this.clash(`edge:${id}`)) return undefined;
		for (const entry of this.entry(id, 'novice', 0)) {
			const { check, clean } = this.check();
			check.edge(entry, cloneState(this.state), 'novice', 'creation', true);
			if (!clean()) continue;
			this.state.edges.push(edgeState(entry, 'creation', 'novice'));
			return entry;
		}
		return undefined;
	}

	/**
	 * Traits that stand between this one and the Edges it most wants, so that skills and attributes
	 * are raised to some purpose.
	 */
	private goals(rank: RankId): Set<string> {
		const out = new Set<string>();
		const mods = collectMods(this.state, this.rules);
		let looked = 0;
		for (const id of this.wanted) {
			if (looked >= 4) break;
			const item = this.rules.get('edge', id);
			if (!item) continue;
			const missing = item.requirements.filter(
				(r) => checkRequirement(r, this.state, this.rules, mods, rank) === 'unmet'
			);
			const traits: string[] = [];
			let within = true;
			for (const r of missing) {
				const [first] = this.rules.requirement(r).anyOf;
				if (first?.type === 'attribute') traits.push(first.attribute);
				else if (first?.type === 'skill') traits.push(first.skill);
				else if (first?.type === 'rank') within &&= rankIndex(first.rank) <= rankIndex(rank) + 1;
				else within = false;
			}
			if (!within || !traits.length) continue;
			looked++;
			for (const t of traits) out.add(t);
		}
		return out;
	}

	// ---- skills -------------------------------------------------------------------

	/** The specializations of a skill still to be had, the one its weapon calls for first. */
	private nextSpecialization(id: string): string | undefined {
		const item = this.rules.get('skill', id);
		if (!item?.specialized) return undefined;
		const have = this.state.skills.get(id)?.specializations ?? [];
		const first = this.loadout?.specializations[id];
		if (first && !have.includes(first)) return first;
		const own = this.a.specializations[id];
		const list = own ?? (have.length ? [] : (item.specializations ?? this.data.archetypes.trades));
		const open = list.filter((s) => !have.includes(s));
		return open.length ? this.chance.pick(open) : undefined;
	}

	/** A skill not had yet, with what it names: a specialization, or which Language. */
	private fresh(id: string): SkillRaise {
		const specialization = this.nextSpecialization(id);
		if (specialization) return { id, specialization };
		const text = this.a.specializations[id];
		return text ? { id, text: this.chance.pick(text) } : id;
	}

	/** Everything a skill point could go to, with its cost and how much this one leans to it. */
	private raises(goals: Set<string>, stretch: number, top = 12) {
		const out: { raise: SkillRaise; cost: number; weight: number }[] = [];
		for (const [id, w] of Object.entries(this.pool.skills)) {
			const item = this.rules.get('skill', id);
			if (!item || w <= 0) continue;
			const s = this.state.skills.get(id);
			const goal = goals.has(id);
			const weight = goal ? w * 3 + 3 : w;
			if (!s) {
				out.push({ raise: this.fresh(id), cost: 1, weight });
				continue;
			}
			if (s.die < top) {
				const cost = s.die < this.state.attributes[item.attribute] ? 1 : 2;
				const over = s.die + 2 - skillCap(goal ? Math.max(4, w) : w);
				// The further along a skill is, the less it calls for more.
				if (over <= stretch * 2)
					out.push({
						raise: id,
						cost,
						weight: (weight * 6) / (s.die - 1) / cost
					});
			}
			const spec = this.a.specializations[id] ? this.nextSpecialization(id) : undefined;
			if (spec && s.die >= 6)
				out.push({ raise: { id, specialization: spec }, cost: 1, weight: w / 3 });
		}
		return out;
	}

	/** Buy skills at creation until the points are gone. */
	buySkills(points: number, train: PersonArchetype['train']): void {
		const buy = (r: SkillRaise) => {
			const id = typeof r === 'string' ? r : r.id;
			const s = this.state.skills.get(id);
			if (!s) {
				const x: Exclude<SkillRaise, string> = typeof r === 'string' ? { id } : r;
				this.state.skills.set(id, {
					id,
					die: 4,
					bonus: 0,
					specializations: x.specialization ? [x.specialization] : [],
					...(x.text ? { text: x.text } : {})
				});
			} else if (typeof r !== 'string' && r.specialization)
				s.specializations.push(r.specialization);
			else s.die = (s.die + 2) as Die;
		};
		const spend = (id: string): boolean => {
			const item = this.rules.get('skill', id)!;
			const s = this.state.skills.get(id);
			const cost = !s || s.die < this.state.attributes[item.attribute] ? 1 : 2;
			if (cost > points) return false;
			buy(s ? id : this.fresh(id));
			points -= cost;
			return true;
		};
		for (const [id, die] of Object.entries(train))
			while ((this.state.skills.get(id)?.die ?? 0) < die) if (!spend(id)) break;
		// Creation is for breadth: nothing is wanted so much yet that all else waits.
		const goals = this.goals('novice');
		for (let stretch = 0; points > 0;) {
			const open = this.raises(goals, stretch, 10).filter((r) => r.cost <= points);
			const next = this.chance.weighted(open.map((r) => [r, r.weight]));
			if (!next) {
				if (stretch++ > 4) throw new Error(`${this.a.id}: ${points} skill points left over.`);
				continue;
			}
			buy(next.raise);
			points -= next.cost;
		}
	}

	// ---- Advances -------------------------------------------------------------------

	private attempt(adv: Advance, n: number): boolean {
		const { check, clean } = this.check();
		const state = cloneState(this.state);
		const tracker = { ...this.tracker, attributeRanks: new Map(this.tracker.attributeRanks) };
		takeAdvance(adv, n, state, tracker, check);
		if (!clean()) return false;
		this.state = state;
		this.tracker = tracker;
		return true;
	}

	private edgeAdvance(n: number): Advance | undefined {
		for (const id of this.wanted) {
			const item = this.rules.get('edge', id);
			if (!item || item.creationOnly || this.clash(`edge:${id}`)) continue;
			for (const { id: edge, ...rest } of this.entry(id, rankForAdvances(n), n)) {
				const adv = { edge, ...rest };
				if (!this.attempt(adv, n)) continue;
				this.wanted = this.wanted.filter((w) => w !== id);
				if (item.repeatable) this.wanted.push(id);
				return adv;
			}
		}
		return undefined;
	}

	private attributeAdvance(n: number): Advance | undefined {
		const goals = this.goals(rankForAdvances(n));
		const order = this.chance.order(
			ATTRIBUTE_IDS.map(
				(a) => [a, (this.pool.attributes[a] ?? 1) * (goals.has(a) ? 3 : 1)] as const
			)
		);
		for (const attribute of order) if (this.attempt({ attribute }, n)) return { attribute };
		return undefined;
	}

	private skillAdvance(n: number): Advance | undefined {
		const goals = this.goals(rankForAdvances(n));
		for (let stretch = 0; stretch < 5; stretch++) {
			const open = this.raises(goals, stretch);
			for (const first of this.chance.order(open.map((r) => [r, r.weight]))) {
				if (first.cost === 2) {
					const adv = { skills: [first.raise] };
					if (this.attempt(adv, n)) return adv;
					continue;
				}
				const seconds = open.filter((r) => r.cost === 1 && idOf(r.raise) !== idOf(first.raise));
				for (const second of this.chance.order(seconds.map((r) => [r, r.weight]))) {
					const adv = { skills: [first.raise, second.raise] };
					if (this.attempt(adv, n)) return adv;
				}
			}
		}
		return undefined;
	}

	/** Take Advance `n`. */
	advance(n: number): Advance {
		this.state.advances = n;
		this.state.rank = rankForAdvances(n);
		const { edge, skill, attribute } = this.a.mix;
		const kinds = this.chance.order([
			['edge', edge],
			['skill', skill],
			// It is open once a Rank, so when it is, it is likely taken.
			['attribute', attribute]
		] as const);
		const take = (kind: 'edge' | 'skill' | 'attribute') =>
			kind === 'edge'
				? this.edgeAdvance(n)
				: kind === 'skill'
					? this.skillAdvance(n)
					: this.attributeAdvance(n);
		for (const kind of [...kinds, 'skill', 'edge'] as const) {
			const adv = take(kind);
			if (adv) return adv;
		}
		// Far past Legendary an archetype can run out of its own ideas; the books have more.
		this.widen();
		const adv = take('skill') ?? take('edge') ?? take('attribute');
		if (!adv) throw new Error(`${this.a.id}: nothing left to take at Advance ${n}.`);
		return adv;
	}

	private widen(): void {
		for (const s of this.rules.all('skill'))
			if (!s.arcane && s.id !== 'language') this.pool.skills[s.id] ??= 0.2;
		const more = this.rules
			.all('edge')
			.filter((e) => !e.takes && e.access === 'open' && !(e.id in this.pool.edges))
			.filter((e) => e.category !== 'harrowed' && e.category !== 'cyber' && e.id !== 'harrowed');
		for (const e of more) this.pool.edges[e.id] = 0.2;
		this.wanted.push(...this.chance.order(more.map((e) => [e.id, 1] as const)));
	}

	/** The Edges this one will reach for, in an order of its own. */
	want(): void {
		this.wanted = this.chance.order(
			Object.entries(this.pool.edges).map(([id, p]) => [id, typeof p === 'object' ? p.weight : p])
		);
	}
}

const idOf = (r: SkillRaise) => (typeof r === 'string' ? r : r.id);

// ---- who they are ---------------------------------------------------------------

interface Person {
	name: string;
	/** "A woman of 34 who never sits with her back to a door." */
	line?: string;
}

function person(
	a: Archetype,
	seed: string,
	opts: GenerateOptions,
	data: GeneratorData
): Person | undefined {
	const names = a.names ? data.archetypes.names[a.names] : undefined;
	if (!names) return undefined;
	const chance = new Chance(`person ${a.id} ${seed}`);
	// Everything is drawn whether or not it is used, so that asking for a woman keeps the rest.
	const drawnSex: Sex = chance.next() < 0.5 ? 'woman' : 'man';
	const at = chance.next();
	const given = chance.next();
	const family = chance.next();
	const manner = chance.next();
	const sex = opts.sex ?? drawnSex;
	let [low, high] = a.age;
	if (opts.age) {
		const [from, to] = AGES[opts.age];
		// An archetype too old or young for the band keeps its nearest age.
		low = Math.min(Math.max(low, from), high);
		high = Math.max(Math.min(high, to), low);
	}
	const age = low + Math.floor(at * (high - low + 1));
	const from = <T>(list: readonly T[], x: number) => list[Math.floor(x * list.length)];
	const parts = [
		a.title,
		from(sex === 'woman' ? names.women : names.men, given),
		from(names.family, family)
	];
	const habit = from(data.archetypes.manners, manner);
	const name = opts.name?.trim() || parts.filter(Boolean).join(' ');
	if (names.ageless) return { name };
	return {
		name,
		line: `A ${sex} of ${age}${habit ? `, who ${habit}` : ''}.`
	};
}

// ---- people, from creation --------------------------------------------------------

const SPENDS: [{ attributes: number; edges: number; skills: number }, number][] = [
	[{ attributes: 1, edges: 1, skills: 0 }, 4],
	[{ attributes: 2, edges: 0, skills: 0 }, 2],
	[{ attributes: 0, edges: 2, skills: 0 }, 2],
	[{ attributes: 1, edges: 0, skills: 2 }, 2],
	[{ attributes: 0, edges: 1, skills: 2 }, 1]
];

/** Four points of Hindrances: two Major, or one and two Minor. */
function hindrances(a: PersonArchetype, seed: string, data: GeneratorData): HindranceEntry[] {
	const chance = new Chance(`hindrances ${a.id} ${seed}`);
	const pool = merged(a, data).hindrances;
	const apart = data.archetypes.apart;
	const out: HindranceEntry[] = [];
	const pattern = chance.next() < 0.3 ? ['major', 'major'] : ['major', 'minor', 'minor'];
	for (const as of pattern) {
		const open = Object.entries(pool).filter(([id, p]) => {
			const severity = data.rules.get('hindrance', id)?.severity;
			const wants = typeof p === 'object' ? p.as : undefined;
			return (
				(severity === as || (severity === 'minor-or-major' && (!wants || wants === as))) &&
				!out.some(
					(h) =>
						h.id === id ||
						apart.some(
							([x, y]) =>
								(x === `hindrance:${id}` && y === `hindrance:${h.id}`) ||
								(y === `hindrance:${id}` && x === `hindrance:${h.id}`)
						)
				)
			);
		});
		const id = chance.weighted(
			open.map(([k, p]) => [k, typeof p === 'object' ? p.weight : p] as const)
		);
		if (!id) throw new Error(`${a.id}: no ${as} Hindrance to take.`);
		const p = pool[id];
		const text = typeof p === 'object' && p.text ? chance.pick(p.text) : undefined;
		out.push({
			id,
			...(data.rules.get('hindrance', id)!.severity === 'minor-or-major'
				? { major: as === 'major' }
				: {}),
			...(text ? { text } : {})
		});
	}
	return out;
}

function attributes(
	a: PersonArchetype,
	seed: string,
	flaws: HindranceEntry[],
	data: GeneratorData
) {
	const chance = new Chance(`attributes ${a.id} ${seed}`);
	const pool = merged(a, data).attributes;
	const spend = chance.weighted(SPENDS)!;
	const dice: Record<AttributeId, Die> = {
		agility: 4,
		smarts: 4,
		spirit: 4,
		strength: 4,
		vigor: 4
	};
	const budget = creationBudget({ hindrances: flaws, hindrancePoints: spend }, data.rules);
	let points = budget.attributes;
	for (const [id, die] of Object.entries(a.minimum) as [AttributeId, Die][]) {
		points -= stepsAboveD4(die) - stepsAboveD4(dice[id]);
		dice[id] = die;
	}
	while (points > 0) {
		const id = chance.weighted(
			ATTRIBUTE_IDS.map((x) => {
				const w = pool[x] ?? 1;
				const cap = w >= 4 ? 10 : 8;
				return [x, dice[x] < cap ? w / (dice[x] - 2) : 0] as const;
			})
		);
		if (!id) throw new Error(`${a.id}: ${points} attribute points left over.`);
		dice[id] = (dice[id] + 2) as Die;
		points--;
	}
	return { dice, spend, budget };
}

/** What $250 buys (Section 5): armor and a second weapon, and the rest kept. */
function shopping(chance: Chance, state: State, loadout: Loadout, data: GeneratorData) {
	const { rules, archetypes } = data;
	let silver = rules.setting('startingSilver', 250);
	const armor: ArmorRef[] = [...loadout.armor];
	const gear: string[] = [];
	const covered = new Set(
		armor.flatMap((r) => (typeof r === 'string' ? (rules.get('armor', r)?.covers ?? []) : r.covers))
	);
	/** "shooting/long-gun/manual" is Shooting's "Long Gun, Manual". */
	const canUse = (spec: string) => {
		const [skill, ...rest] = spec.split('/');
		const own = state.skills.get(skill!)?.specializations ?? [];
		return own.some((s) => s.toLowerCase().replace(/[^a-z]+/g, '-') === rest.join('-'));
	};
	for (const id of chance.order(Object.entries(archetypes.shop)).slice(0, 3)) {
		const piece = rules.get('armor', id);
		if (piece) {
			const min = Number(piece.minStr?.slice(1) ?? 4);
			if (!piece.cost || piece.cost > silver || state.attributes.strength < min) continue;
			if (piece.covers.some((c) => covered.has(c))) continue;
			for (const c of piece.covers) covered.add(c);
			silver -= piece.cost;
			armor.push(id);
			continue;
		}
		const gun = rules.get('weapon', id);
		if (!gun?.cost || gun.cost > silver || !canUse(gun.spec)) continue;
		if (loadout.gear.some((g) => g.includes(gun.name))) continue;
		silver -= gun.cost;
		gear.push(gun.name);
	}
	return { armor, gear: [...gear, `$${silver} in silver`] };
}

function makePerson(
	a: PersonArchetype,
	seed: Seed,
	opts: GenerateOptions,
	data: GeneratorData
): CharacterDoc {
	const { rules } = data;
	const kind = opts.kind ?? 'pc';
	const n = opts.advances ?? 0;
	const who = person(a, seed.person, opts, data);
	const flaws = hindrances(a, seed.hindrances, data);
	const { dice, spend, budget } = attributes(a, seed.attributes, flaws, data);
	const chance = new Chance(`rest ${a.id} ${formatSeed({ ...seed, person: '' })}`);

	const loadout = chance.weighted(
		a.loadouts.map((l) => [l, l.for && l.for !== kind ? 0 : l.weight] as const)
	);
	if (!loadout) throw new Error(`${a.id}: no loadout for ${kind}.`);
	const coreSkill = chance.pick(a.core);
	const doc = CharacterDoc.parse({
		schema: 1,
		ruleset: rules.ruleset.id,
		name: who?.name ?? a.name,
		kind,
		wildCard: kind === 'pc' || (opts.wildCard ?? true),
		...(a.background ? { background: a.background } : {}),
		...(who?.line ? { concept: who.line } : {}),
		targetAdvances: n,
		build: {
			mode: 'ledger',
			creation: {
				attributes: dice,
				coreSkill,
				skills: [],
				hindrances: flaws,
				hindrancePoints: spend
			}
		}
	});
	if (doc.build.mode !== 'ledger') throw new Error('unreachable');
	const creation = doc.build.creation;

	const maker = new Maker(a, chance, data, doc, loadout);
	const quiet = new Checker(rules, new Report());
	maker.state = replay(doc, doc.build, rules, quiet).state;
	// A core skill that is specialized needs its specialization from the start (Section 4).
	for (const id of coreSkills(maker.state, rules)) {
		const s = maker.state.skills.get(id)!;
		if (!rules.get('skill', id)?.specialized) continue;
		s.specializations = [
			loadout.specializations[id] ?? chance.pick(a.specializations[id] ?? data.archetypes.trades)
		];
	}
	maker.want();
	// Whoever owns a weapon has at least the skill to use it.
	const armed = Object.keys(loadout.specializations).map((id) => [id, a.train[id] ?? 4] as const);
	const train = { ...a.train, ...Object.fromEntries(armed) };
	// No archetype is Elderly, whose further points are for Smarts skills only.
	maker.buySkills(budget.skills, train);
	creation.skills = [...maker.state.skills.values()]
		.filter(
			(s) => s.die > 4 || s.specializations.length || s.text || !isCore(maker.state, rules, s.id)
		)
		.map((s): SkillEntry => ({
			id: s.id,
			die: s.die,
			specializations: s.specializations,
			...(s.text ? { text: s.text } : {})
		}));

	const take = (id: string): boolean => {
		const e = maker.creationEdge(id);
		if (!e) return false;
		creation.edges.push(e);
		maker.wanted = maker.wanted.filter((w) => w !== id || rules.get('edge', id)?.repeatable);
		return true;
	};
	if (a.arcane && !take('arcane-background'))
		throw new Error(`${a.id}: cannot take Arcane Background (${a.arcane}).`);
	for (const id of [...maker.wanted]) {
		if (creation.edges.length >= budget.edges) break;
		take(id);
	}
	if (creation.edges.length < budget.edges)
		throw new Error(`${a.id}: no Edge left to take at creation.`);

	// What the silver buys is settled before any Advance, so that it is the same at every level.
	const bought = shopping(chance, maker.state, loadout, data);
	doc.gear = [...loadout.gear, ...data.archetypes.kit, ...bought.gear];
	const down = data.archetypes.pack.filter((g) => doc.gear.includes(g));
	if (down.length) doc.carry = down.map((item) => ({ item, left: true }));
	doc.worn = { armor: bought.armor };

	for (let i = 1; i <= n; i++) doc.build.advances.push(maker.advance(i));
	return doc;
}

const isCore = (state: State, rules: Rules, id: string) => coreSkills(state, rules).has(id);

// ---- Section 24's profiles, with Advances ------------------------------------------

function makeFromProfile(
	a: ProfileArchetype,
	seed: Seed,
	opts: GenerateOptions,
	data: GeneratorData
): CharacterDoc {
	const base = data.profiles.find((p) => p.id === a.profile)?.doc;
	if (base?.build.mode !== 'sheet') throw new Error(`Archetype "${a.id}" has no profile.`);
	const wildCard = opts.wildCard ?? a.wildCard ?? base.wildCard;
	// An Extra stands for all of its kind; a Wild Card is someone.
	const who = wildCard ? person(a, seed.person, opts, data) : undefined;
	const doc: CharacterDoc = {
		...structuredClone(base),
		name: opts.name?.trim() || who?.name || a.name,
		wildCard,
		...(who?.line ? { concept: who.line } : {})
	};
	if (doc.build.mode !== 'sheet') throw new Error('unreachable');
	const chance = new Chance(`rest ${a.id} ${seed.rest}`);
	const maker = new Maker(a, chance, data, doc, undefined);
	maker.state = sheetState(doc, doc.build, data.rules);
	maker.want();
	const from = doc.build.advances;
	const to = Math.max(from, opts.advances ?? from);
	for (let i = from + 1; i <= to; i++) maker.advance(i);
	if (to === from) return doc;
	doc.build.advances = to;
	doc.build.attributes = { ...maker.state.attributes };
	doc.build.skills = [...maker.state.skills.values()].map((s) => ({
		id: s.id,
		die: s.die,
		...(s.bonus ? { bonus: s.bonus } : {}),
		specializations: s.specializations,
		...(s.text ? { text: s.text } : {}),
		...(s.name ? { name: s.name } : {})
	}));
	doc.build.edges = maker.state.edges.map((e) => ({
		id: e.id,
		...(e.choice ? { choice: e.choice } : {}),
		...(e.powers.length ? { powers: e.powers } : {})
	}));
	return doc;
}

// ---- in all ---------------------------------------------------------------------------

export function findArchetype(id: string, data: GeneratorData): Archetype | undefined {
	const { people, profiles } = data.archetypes;
	return people.find((a) => a.id === id) ?? profiles.find((a) => a.id === id);
}

/** The fewest Advances an archetype can have: what its profile is printed with. */
export function leastAdvances(a: Archetype, data: GeneratorData): number {
	if (isPerson(a)) return 0;
	const build = data.profiles.find((p) => p.id === a.profile)?.doc.build;
	return build?.mode === 'sheet' ? build.advances : 0;
}

export function generate(
	a: Archetype,
	seed: string,
	opts: GenerateOptions,
	data: GeneratorData
): Generated {
	const parts = parseSeed(seed);
	const doc = isPerson(a)
		? makePerson(a, parts, opts, data)
		: makeFromProfile(a, parts, opts, data);
	return { doc: CharacterDoc.parse(doc), seed: formatSeed(parts) };
}

export interface SquadMember {
	doc: CharacterDoc;
	count: number;
}

/** A squad: one stat block for each kind of member, and `more` Advances on top of the usual. */
export function generateSquad(
	squad: Squad,
	seed: string,
	more: number,
	data: GeneratorData
): SquadMember[] {
	const s = formatSeed(parseSeed(seed));
	const chance = new Chance(`squad ${squad.id} ${s}`);
	return squad.members.map((m, i) => {
		const a = findArchetype(m.archetype, data);
		if (!a) throw new Error(`Squad "${squad.id}" has no archetype "${m.archetype}".`);
		const count = Array.isArray(m.count) ? chance.between(...m.count) : m.count;
		const opts = { kind: 'npc' as const, advances: (m.advances ?? leastAdvances(a, data)) + more };
		return { doc: generate(a, `${s} ${i}`, opts, data).doc, count };
	});
}
