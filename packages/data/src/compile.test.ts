import { describe, expect, it } from 'vitest';
import { compileRuleset, forAudience, type SourceFile } from './compile.ts';
import { Ruleset } from './schema.ts';

const src = { book: 'SWADE', page: 1 } as const;
const edge = (id: string, extra: Record<string, unknown> = {}) => ({
	id,
	name: id,
	kind: 'edge',
	category: 'combat',
	source: src,
	provenance: 'SWADE',
	summary: `${id}.`,
	...extra
});
const power = (id: string) => ({
	id,
	name: id,
	kind: 'power',
	rank: 'novice',
	pp: 2,
	range: 'Sm',
	duration: '5',
	source: src,
	provenance: 'SWADE',
	summary: `${id}.`
});

function run(layers: Record<string, { items?: unknown[]; ops?: unknown[] }>, schemaOnly = false) {
	const map = new Map<string, SourceFile[]>(
		Object.entries(layers).map(([layer, f]) => [
			layer,
			[{ file: `${layer}.yaml`, data: { layer, ...f } }]
		])
	);
	const rs = Ruleset.parse({ id: 't', name: 't', version: '0', layers: Object.keys(layers) });
	return compileRuleset(rs, map, { schemaOnly });
}

const ids = (r: ReturnType<typeof run>) => r.ruleset.items.map((i) => i.id);

describe('compileRuleset', () => {
	it('adds items and rejects duplicate ids across layers', () => {
		const r = run({ a: { items: [edge('x')] }, b: { items: [edge('x')] } });
		expect(r.errors).toEqual(['b.yaml: duplicate edge id "x"']);
	});

	it('lets two kinds share an id, and makes an op name the kind when they do', () => {
		const skill = {
			id: 'psionics',
			name: 'Psionics',
			kind: 'skill',
			attribute: 'smarts',
			source: src,
			provenance: 'SWADE',
			summary: 'Arcane skill.'
		};
		const ab = {
			id: 'psionics',
			name: 'Psionics',
			kind: 'arcane-background',
			skill: 'psionics',
			startingPowers: 3,
			startingPp: 10,
			powerList: 'any',
			source: src,
			provenance: 'SWADE',
			summary: 'Psionics.'
		};
		const r = run({
			a: { items: [skill, ab] },
			b: {
				ops: [
					{ op: 'ban', id: 'psionics', reason: 'ambiguous' },
					{ op: 'ban', id: 'psionics', kind: 'arcane-background', reason: 'r' }
				]
			}
		});
		expect(r.errors).toEqual([
			'b.yaml ops[0]: "psionics" names skill and arcane-background; add kind'
		]);
		expect(r.ruleset.items.map((i) => i.kind)).toEqual(['skill']);
	});

	it('a patch that sets one field keeps every other field, defaults included', () => {
		const r = run({
			a: {
				items: [
					edge('marksman'),
					edge('x', { visibility: 'gm', access: 'gm', requirements: ['edge:marksman'] })
				]
			},
			b: { ops: [{ op: 'patch', id: 'x', set: { summary: 'New words.' }, reason: 'test' }] }
		});
		expect(r.errors).toEqual([]);
		const x = r.ruleset.items.find((i) => i.id === 'x')!;
		expect(x).toMatchObject({
			summary: 'New words.',
			visibility: 'gm',
			access: 'gm',
			requirements: ['edge:marksman'],
			layer: 'a'
		});
	});

	it('appends to an Arcane Background power list without duplicates', () => {
		const ab = {
			id: 'witch',
			name: 'Witch',
			kind: 'arcane-background',
			skill: 'spellcasting',
			startingPowers: 3,
			startingPp: 10,
			powerList: ['bolt'],
			source: src,
			provenance: 'DL',
			summary: 'Witch.'
		};
		const skill = {
			id: 'spellcasting',
			name: 'Spellcasting',
			kind: 'skill',
			attribute: 'smarts',
			source: src,
			provenance: 'SWADE',
			summary: 'Arcane skill.'
		};
		const r = run({
			a: { items: [ab, skill, power('bolt'), power('teleport')] },
			b: {
				ops: [
					{ op: 'patch', id: 'witch', append: { powerList: ['teleport', 'bolt'] }, reason: '§6' }
				]
			}
		});
		expect(r.errors).toEqual([]);
		expect(r.ruleset.items.find((i) => i.id === 'witch')).toMatchObject({
			powerList: ['bolt', 'teleport']
		});

		const removed = run({
			a: { items: [ab, skill, power('bolt'), power('teleport')] },
			b: { ops: [{ op: 'patch', id: 'witch', remove: { powerList: ['bolt'] }, reason: '§6' }] }
		});
		expect(removed.errors).toEqual([]);
		expect(removed.ruleset.items.find((i) => i.id === 'witch')).toMatchObject({ powerList: [] });

		const absent = run({
			a: { items: [ab, skill, power('bolt'), power('teleport')] },
			b: { ops: [{ op: 'patch', id: 'witch', remove: { powerList: ['teleport'] }, reason: '§6' }] }
		});
		expect(absent.errors.join()).toMatch(/not there/);
	});

	it('rejects a patch that would make an item invalid, or names unknown fields', () => {
		const r = run({
			a: { items: [edge('x')] },
			b: {
				ops: [
					{ op: 'patch', id: 'x', set: { category: 'nonsense' }, reason: 'r' },
					{ op: 'patch', id: 'x', set: { strian: 2 }, reason: 'r' }
				]
			}
		});
		expect(r.errors).toHaveLength(2);
		expect(r.errors[1]).toContain('unknown fields strian');
	});

	it('bans items and records why', () => {
		const r = run({
			a: { items: [edge('soul-drain'), edge('alertness')] },
			b: { ops: [{ op: 'ban', id: 'soul-drain', reason: '§5' }] }
		});
		expect(ids(r)).toEqual(['alertness']);
		expect(r.ruleset.banned).toMatchObject([
			{ id: 'soul-drain', from: 'a', by: 'b', reason: '§5' }
		]);
	});

	it('restricts a layer to an allow-list of one kind', () => {
		const r = run({
			swade: { items: [edge('alertness')] },
			dlww: { items: [edge('grit'), edge('agent'), power('numb')] },
			house: {
				ops: [{ op: 'restrict', kind: 'edge', layer: 'dlww', allow: ['grit'], reason: '§5' }]
			}
		});
		expect(r.errors).toEqual([]);
		expect(ids(r).sort()).toEqual(['alertness', 'grit', 'numb']);
		expect(r.ruleset.banned.map((b) => b.id)).toEqual(['agent']);
	});

	it('reports an allow-list entry that does not exist', () => {
		const r = run({
			dlww: { items: [edge('grit')] },
			house: {
				ops: [{ op: 'restrict', kind: 'edge', layer: 'dlww', allow: ['gritt'], reason: 'r' }]
			}
		});
		expect(r.errors[0]).toContain('allows "gritt"');
	});

	it('resolves requirement ids, warning on banned ones and failing on unknown ones', () => {
		const r = run({
			a: { items: [edge('a'), edge('b', { requirements: ['edge:a', 'edge:zzz | power:bolt'] })] },
			b: { ops: [{ op: 'ban', id: 'a', reason: 'r' }] }
		});
		expect(r.warnings).toEqual(['[a] edge b: refers to banned edge "a"']);
		expect(r.errors).toEqual([
			'[a] edge b: unknown edge "zzz"',
			'[a] edge b: unknown power "bolt"'
		]);
	});

	it('checks DSL syntax but not ids in schema-only mode', () => {
		const r = run({ a: { items: [edge('b', { requirements: ['edge:zzz', 'Novice'] })] } }, true);
		expect(r.errors).toEqual(['[a] edge b: cannot parse requirement "Novice"']);
	});

	it('gives players no GM-only items or bans', () => {
		const r = run({
			a: {
				items: [
					edge('open'),
					edge('secret', { visibility: 'gm' }),
					edge('gone', { visibility: 'gm' })
				]
			},
			b: { ops: [{ op: 'ban', id: 'gone', reason: 'r' }] }
		});
		const p = forAudience(r.ruleset, 'player');
		expect(p.items.map((i) => i.id)).toEqual(['open']);
		expect(p.banned).toEqual([]);
		expect(forAudience(r.ruleset, 'gm').items).toHaveLength(2);
	});
});

describe('vehicle items', () => {
	const base = (id: string, kind: string, extra: Record<string, unknown>) => ({
		id,
		name: id,
		kind,
		source: src,
		provenance: 'SFC',
		summary: `${id}.`,
		...extra
	});
	const mod = (id: string, extra: Record<string, unknown> = {}) =>
		base(id, 'vehicle-mod', { group: 'core', slots: 1, max: 1, ...extra });
	const gun = (id: string, extra: Record<string, unknown> = {}) =>
		base(id, 'vehicle-weapon', { damage: '2d8', shots: 10, heavyWeapon: false, ...extra });
	const errorsOf = (...items: unknown[]) => run({ a: { items } }).errors;

	it('resolves the Mods, locomotion and weapons an item names', () => {
		expect(
			errorsOf(
				mod('m', { excludes: ['x1'], needsOne: ['x2'], locomotion: ['x3'] }),
				gun('g', { slotsOf: 'x4' }),
				gun('h', { slots: 1, minSize: 1, replacedBy: ['x5'] }),
				base('l', 'vehicle-load', { weapon: 'x6', cancels: ['x7'] })
			)
		).toEqual([
			'[a] vehicle-mod m: unknown locomotion "x3"',
			'[a] vehicle-mod m: unknown vehicle-mod "x1"',
			'[a] vehicle-mod m: unknown vehicle-mod "x2"',
			'[a] vehicle-weapon g: unknown vehicle-weapon "x4"',
			'[a] vehicle-weapon h: unknown vehicle-weapon "x5"',
			'[a] vehicle-load l: unknown vehicle-weapon "x6"',
			'[a] vehicle-load l: unknown vehicle-mod "x7"'
		]);
	});

	it('wants a weapon to state its slots or take those of one that does', () => {
		const own = gun('own', { slots: 1, minSize: 2 });
		expect(errorsOf(own, gun('g', { slotsOf: 'own' }))).toEqual([]);
		const either = '[a] vehicle-weapon g: give either slotsOf, or both slots and minSize';
		expect(errorsOf(gun('g'))).toEqual([either]);
		expect(errorsOf(gun('g', { slots: 1 }))).toEqual([either]);
		expect(errorsOf(own, gun('g', { slotsOf: 'own', slots: 1 }))).toEqual([either]);
		expect(errorsOf(own, gun('g', { slotsOf: 'own' }), gun('h', { slotsOf: 'g' }))).toEqual([
			'[a] vehicle-weapon h: slotsOf "g" has no slots of its own'
		]);
		expect(errorsOf(gun('g', { slots: 1, minSize: 1, damage: undefined }))).toEqual([
			'[a] vehicle-weapon g: needs damage or modes'
		]);
	});
});
