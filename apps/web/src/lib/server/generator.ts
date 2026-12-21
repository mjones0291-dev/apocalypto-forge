import {
	ArchetypeFile,
	formatSeed,
	generate,
	generateSquad,
	isPerson,
	leastAdvances,
	loadArchetypes,
	parseSeed,
	reroll,
	SEED_PARTS,
	type AgeBand,
	type Archetype,
	type Generated,
	type GenerateOptions,
	type GeneratorData,
	type Pool,
	type SeedPart,
	type Sex,
	type Squad,
	type SquadMember
} from '@sw-char/engine';
import { parse } from 'yaml';
import type { Role } from './auth.ts';
import { bestiary } from './bestiary.ts';
import { CharacterError } from './characters.ts';
import { rules } from './ruleset.ts';

/**
 * The random generator. The archetypes are bundled into the server build as text and stay on the
 * server: Section 24's are the GM's, and a player is not told that they exist. A character is
 * always made here from its archetype and seed, for the preview and again when it is saved.
 */
const files = import.meta.glob<string>('../../../../../packages/data/archetypes/*.yaml', {
	query: '?raw',
	import: 'default',
	eager: true
});

const data: GeneratorData = {
	rules,
	archetypes: loadArchetypes(
		Object.keys(files)
			.sort()
			.map((f) => ArchetypeFile.parse(parse(files[f]!)))
	),
	profiles: bestiary
};

export const MAX_ADVANCES = 100;
export const MAX_MORE = 40;

/** The archetypes a user may generate from, in the order they are listed. */
export function archetypesFor(role: Role): Archetype[] {
	return [...data.archetypes.people, ...data.archetypes.profiles].filter(
		(a) => role === 'gm' || (!a.gm && isPerson(a))
	);
}

/** The weights an archetype draws on besides its own. */
export const poolsOf = (a: Archetype): Pool[] =>
	a.pools.flatMap((id) => data.archetypes.pools[id] ?? []);

export const squads: Squad[] = data.archetypes.squads;

type Fields = { get(name: string): unknown };
const field = (f: Fields, name: string) => {
	const v = f.get(name);
	return typeof v === 'string' ? v : '';
};
const oneOf = <T extends string>(value: string, list: readonly T[]): T | undefined =>
	list.find((x) => x === value);
const whole = (text: string, low: number, high: number, usual: number) => {
	const n = text.trim() ? Math.trunc(Number(text)) : NaN;
	return Number.isNaN(n) ? usual : Math.min(high, Math.max(low, n));
};

export interface Request {
	archetype: Archetype;
	seed: string;
	/** What the page should show as chosen: every field filled in. */
	advances: number;
	least: number;
	kind: 'pc' | 'npc';
	wildCard: boolean;
	/** Whether one of these is a Wild Card when nothing is said. */
	usual: boolean;
	sex: Sex | '';
	age: AgeBand | '';
}

/**
 * What to make, from the address or a form. A level or a kind that does not fit is set right; an
 * archetype the user may not have is refused just as one that does not exist.
 */
export function readRequest(f: Fields, role: Role): Request {
	const list = archetypesFor(role);
	const id = field(f, 'archetype');
	const archetype = id ? list.find((a) => a.id === id) : list[0];
	if (!archetype) throw new CharacterError(404, 'No such archetype.');
	const least = leastAdvances(archetype, data);
	const person = isPerson(archetype);
	const kind = role === 'gm' && (field(f, 'kind') !== 'pc' || !person) ? 'npc' : 'pc';
	const usual =
		person || (data.profiles.find((p) => p.id === archetype.profile)?.doc.wildCard ?? false);
	const wild = field(f, 'wild');
	return {
		archetype,
		seed: formatSeed(parseSeed(field(f, 'seed').slice(0, 100))),
		// A profile as printed is in the bestiary already, so one made here starts a little further on.
		advances: whole(field(f, 'advances'), least, MAX_ADVANCES, person ? 0 : least + 2),
		least,
		kind,
		wildCard: kind === 'pc' || (wild ? wild === 'yes' : usual),
		usual,
		sex: oneOf(field(f, 'sex'), ['woman', 'man']) ?? '',
		age: oneOf(field(f, 'age'), ['young', 'adult', 'older']) ?? ''
	};
}

export function make(r: Request): Generated {
	const opts: GenerateOptions = {
		advances: r.advances,
		kind: r.kind,
		wildCard: r.wildCard,
		...(r.sex ? { sex: r.sex } : {}),
		...(r.age ? { age: r.age } : {})
	};
	return generate(r.archetype, r.seed, opts, data);
}

/** The next seed: what is ticked stays as it is, and the rest is rolled again. */
export function nextSeed(seed: string, keep: string[]): string {
	const kept: Partial<Record<SeedPart, boolean>> = {};
	for (const k of SEED_PARTS) kept[k] = !!seed.trim() && keep.includes(k);
	return formatSeed(reroll(parseSeed(seed.slice(0, 100)), kept, Math.random));
}

export interface SquadRequest {
	squad: Squad;
	seed: string;
	more: number;
}

export function readSquad(f: Fields): SquadRequest {
	const id = field(f, 'squad');
	const squad = id ? squads.find((s) => s.id === id) : squads[0];
	if (!squad) throw new CharacterError(404, 'No such squad.');
	return {
		squad,
		seed: formatSeed(parseSeed(field(f, 'seed').slice(0, 100))),
		more: whole(field(f, 'more'), 0, MAX_MORE, 0)
	};
}

export function makeSquad(r: SquadRequest): SquadMember[] {
	return generateSquad(r.squad, r.seed, r.more, data);
}

/** "Covenant squad (Sergeant Otis Dade)": named for whoever leads it. */
export function squadName(r: SquadRequest, members: SquadMember[]): string {
	const leader = members.find((m) => m.doc.wildCard && m.count === 1);
	return leader ? `${r.squad.name} (${leader.doc.name})` : r.squad.name;
}
