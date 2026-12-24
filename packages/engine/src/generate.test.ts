import { describe, expect, it } from 'vitest';
import {
	compactStatBlock,
	evaluate,
	findArchetype,
	formatSeed,
	generate,
	generateSquad,
	isPerson,
	leastAdvances,
	parseSeed,
	reroll,
	type CharacterDoc,
	type GenerateOptions
} from './index.ts';
import { testData, testRules } from './test-data.ts';

const data = testData();
const { rules, archetypes, profiles } = data;
const all = [...archetypes.people, ...archetypes.profiles];
const make = (id: string, seed: string, opts: GenerateOptions = {}) =>
	generate(findArchetype(id, data)!, seed, opts, data);
const creation = (d: CharacterDoc) => {
	if (d.build.mode !== 'ledger') throw new Error('not a ledger');
	return d.build.creation;
};
const advances = (d: CharacterDoc) => (d.build.mode === 'ledger' ? d.build.advances : []);
const some = Array.from({ length: 40 }, (_, i) => `t${i}`);

describe('the archetypes', () => {
	it('has one for every background, and Section 24 kept for the GM', () => {
		const backgrounds = new Set(archetypes.people.map((a) => a.background));
		expect(rules.all('background').filter((b) => !backgrounds.has(b.id))).toEqual([]);
		expect(archetypes.profiles.filter((a) => !a.gm)).toEqual([]);
		expect(archetypes.people.filter((a) => a.gm)).toEqual([]);
	});

	it('names only things the ruleset has', () => {
		const missing: string[] = [];
		const want = (kind: Parameters<typeof rules.get>[0], id: string, at: string) => {
			if (!rules.get(kind, id)) missing.push(`${at}: ${kind} ${id}`);
		};
		const lists = [
			...Object.entries(archetypes.pools).map(([id, p]) => ({ ...p, id: `pool ${id}` })),
			...all.map((a) => ({ hindrances: {}, ...a }))
		];
		for (const l of lists) {
			for (const id of Object.keys(l.skills)) want('skill', id, l.id);
			for (const id of Object.keys(l.edges)) want('edge', id, l.id);
			for (const id of Object.keys(l.hindrances)) want('hindrance', id, l.id);
		}
		for (const a of all) {
			for (const p of a.pools) if (!archetypes.pools[p]) missing.push(`${a.id}: pool ${p}`);
			if (a.names && !archetypes.names[a.names]) missing.push(`${a.id}: names ${a.names}`);
			for (const id of Object.keys(a.powers)) want('power', id, a.id);
			for (const [skill, list] of Object.entries(a.specializations)) {
				want('skill', skill, a.id);
				const known = rules.get('skill', skill)?.specializations;
				for (const s of list) if (known && !known.includes(s)) missing.push(`${a.id}: ${s}`);
			}
			if (!isPerson(a)) {
				if (!profiles.some((p) => p.id === a.profile)) missing.push(`${a.id}: ${a.profile}`);
				continue;
			}
			if (a.arcane) want('arcane-background', a.arcane, a.id);
			for (const id of Object.keys(a.train)) want('skill', id, a.id);
			for (const l of a.loadouts) {
				for (const p of l.armor) if (typeof p === 'string') want('armor', p, a.id);
				for (const [skill, s] of Object.entries(l.specializations))
					if (rules.get('skill', skill)?.specializations?.includes(s) === false)
						missing.push(`${a.id}: ${s}`);
			}
		}
		for (const ref of archetypes.apart.flat()) {
			const [kind, id] = ref.split(':') as ['hindrance' | 'edge', string];
			want(kind, id, 'apart');
		}
		for (const id of Object.keys(archetypes.shop))
			if (!rules.get('armor', id)?.cost && !rules.get('weapon', id)?.cost) missing.push(id);
		for (const s of archetypes.squads)
			for (const m of s.members)
				if (!findArchetype(m.archetype, data)) missing.push(`${s.id}: ${m.archetype}`);
		expect(missing).toEqual([]);
	});
});

describe('what players may see', () => {
	it('is all that the open archetypes name', () => {
		const theirs = testRules('player');
		const missing: string[] = [];
		const want = (kind: 'edge' | 'hindrance' | 'power' | 'skill', ids: object, at: string) => {
			for (const id of Object.keys(ids))
				if (!theirs.get(kind, id)) missing.push(`${at}: ${kind} ${id}`);
		};
		for (const a of archetypes.people.filter((x) => !x.gm)) {
			want('power', a.powers, a.id);
			for (const l of [a, ...a.pools.map((p) => archetypes.pools[p]!)]) {
				want('skill', l.skills, a.id);
				want('edge', l.edges, a.id);
				want('hindrance', l.hindrances, a.id);
			}
		}
		expect(missing).toEqual([]);
	});
});

describe('a seed', () => {
	it('makes the same character every time', () => {
		for (const a of all) {
			const opts = { advances: 9 };
			expect(generate(a, 'again', opts, data)).toEqual(generate(a, 'again', opts, data));
		}
		// Written down: a change here means that seeds people have kept now make someone else.
		const { seed, doc } = make('rancher', 'radio hill', { advances: 6 });
		expect(seed).toBe('oz6b-1no8-vpwg-szhv');
		expect(compactStatBlock(doc, evaluate(doc, rules), rules)).toMatchInlineSnapshot(
			`"**Harlan Lawson (WC).** d6/d8/d8/d8/d4. Athletics d6, Craft (farming) d4, Fighting (Short Blade; Unarmed) d6, Notice d4, Persuasion d6, Riding d8, Shooting (Long Gun, Manual) d6, Stealth d6, Survival d10. Pace 8 (d8); Parry 5; Toughness 5 (1). Edges: Alertness, Brave, Combat Reflexes, Fleet-Footed, Level Headed, Woodsman. Hindrances: Trouble Magnet (Major), Secret (a false name), Ruthless. Gear: lever-action rifle (40 rounds); a horse and tack; cold-weather kit; pack, bedroll, mess kit and canteen; knife; three days' rations; $217 in silver."`
		);
	});

	it('is given back in a form that makes the character again', () => {
		const first = make('drifter', 'Any words at all', { advances: 7 });
		expect(make('drifter', first.seed, { advances: 7 })).toEqual(first);
		expect(formatSeed(parseSeed(first.seed))).toBe(first.seed);
	});

	it('goes on with the same character at a higher level', () => {
		for (const seed of some) {
			const young = make('rancher', seed, { advances: 5 }).doc;
			const old = make('rancher', seed, { advances: 20 }).doc;
			expect(creation(old)).toEqual(creation(young));
			expect(advances(old).slice(0, 5)).toEqual(advances(young));
			expect([old.name, old.gear, old.worn]).toEqual([young.name, young.gear, young.worn]);
		}
	});

	it('gives different people', () => {
		const blocks = some.map((s) => JSON.stringify(make('townie', s, { advances: 4 }).doc.build));
		expect(new Set(blocks).size).toBe(some.length);
	});

	it('keeps what is locked and rolls the rest again', () => {
		let n = 0;
		const random = () => (n = (n + 0.37) % 1);
		const seed = parseSeed('locks');
		const first = make('drifter', formatSeed(seed), { advances: 6 }).doc;
		const roll = (keep: Parameters<typeof reroll>[1]) =>
			make('drifter', formatSeed(reroll(seed, keep, random)), { advances: 6 }).doc;

		const flaws = roll({ hindrances: true });
		expect(creation(flaws).hindrances).toEqual(creation(first).hindrances);
		expect(creation(flaws).skills).not.toEqual(creation(first).skills);
		const body = roll({ attributes: true });
		expect(creation(body).attributes).toEqual(creation(first).attributes);
		const who = roll({ person: true });
		expect([who.name, who.concept]).toEqual([first.name, first.concept]);
		const build = roll({ rest: true });
		expect(build.build).toEqual(first.build);
		expect(build.name).not.toBe(first.name);
	});
});

describe('what is asked for', () => {
	it('gives the sex, the age band and the name', () => {
		for (const seed of some) {
			const woman = make('survivor', seed, { sex: 'woman' }).doc;
			const man = make('survivor', seed, { sex: 'man' }).doc;
			expect(woman.concept).toMatch(/^A woman of/);
			expect(man.concept).toMatch(/^A man of/);
			expect(man.build).toEqual(woman.build);
			const age = (d: CharacterDoc) => Number(/of (\d+)/.exec(d.concept ?? '')![1]);
			expect(age(make('rancher', seed, { age: 'young' }).doc)).toBeLessThan(25);
			expect(age(make('rancher', seed, { age: 'older' }).doc)).toBeGreaterThan(44);
			// Born after the Fall: under twenty-three, whatever is asked.
			expect(age(make('fall-born', seed, { age: 'older' }).doc)).toBeLessThan(23);
			expect(age(make('survivor', seed, { age: 'young' }).doc)).toBeGreaterThan(40);
		}
		expect(make('rancher', 'x', { name: 'Mae West' }).doc.name).toBe('Mae West');
	});

	it('makes every player character a Wild Card, and an NPC either', () => {
		expect(make('rancher', 'x', { kind: 'pc', wildCard: false }).doc.wildCard).toBe(true);
		expect(make('rancher', 'x', { kind: 'npc', wildCard: false }).doc.wildCard).toBe(false);
	});

	it('gives nobody a weapon without the skill, or a player Republic gear beyond the issued rifle', () => {
		for (const a of archetypes.people)
			for (const seed of some) {
				const { doc } = generate(a, seed, { kind: 'pc' }, data);
				const has = new Set(creation(doc).skills.map((s) => s.id));
				if (
					doc.gear.some((g) =>
						/rifle|pistol|revolver|shotgun|bow and|Carbine|M16|FAL|Glock|Beretta|M1911/.test(g)
					)
				)
					expect(has, `${a.id} ${seed}`).toContain('shooting');
				const issued = ['republic', 'galveston'].includes(a.id);
				expect(JSON.stringify(doc.gear).includes('Republic'), a.id).toBe(issued);
				expect(JSON.stringify(doc.worn)).not.toContain('republic-');
			}
	});

	it('spends no more than the $250 of Section 5', () => {
		for (const seed of some) {
			const left = make('rancher', seed).doc.gear.find((g) => g.endsWith('in silver'))!;
			const silver = Number(/\d+/.exec(left)![0]);
			expect(silver).toBeGreaterThanOrEqual(0);
			expect(silver).toBeLessThanOrEqual(250);
		}
	});

	it('gives each arcane archetype its background, its powers and the skill', () => {
		for (const a of archetypes.people.filter((x) => x.arcane))
			for (const seed of some) {
				const ev = evaluate(generate(a, seed, { advances: 6 }, data).doc, rules);
				expect(ev.derived.arcane?.background).toBe(a.arcane);
				expect(ev.derived.arcane?.powers.length).toBe(ev.derived.arcane?.powersAllowed);
				expect(Number(ev.derived.arcane?.skillTrait?.die)).toBeGreaterThanOrEqual(8);
			}
	});
});

describe('Section 24', () => {
	it('is as printed until it is given more Advances', () => {
		for (const a of archetypes.profiles) {
			const base = profiles.find((p) => p.id === a.profile)!.doc;
			const { doc } = generate(a, 'printed', {}, data);
			expect(doc.build, a.id).toEqual(base.build);
			expect(doc.gear, a.id).toEqual(base.gear);
			// Asking for fewer than it is printed with changes nothing.
			expect(generate(a, 'printed', { advances: 0 }, data).doc).toEqual(doc);
		}
	});

	it('keeps abilities, gear and everything printed when it grows', () => {
		for (const a of archetypes.profiles) {
			const base = profiles.find((p) => p.id === a.profile)!.doc;
			const { doc } = generate(a, 'grown', { advances: leastAdvances(a, data) + 6 }, data);
			if (doc.build.mode !== 'sheet' || base.build.mode !== 'sheet') throw new Error('sheet');
			expect(doc.abilities).toEqual(base.abilities);
			expect(doc.build.edges.map((e) => e.id)).toEqual(
				expect.arrayContaining(base.build.edges.map((e) => e.id))
			);
			for (const s of base.build.skills)
				expect(doc.build.skills.find((x) => x.id === s.id)!.die).toBeGreaterThanOrEqual(s.die);
			expect(doc.build).not.toEqual(base.build);
		}
	});

	it('gives a Covenant squad: a sergeant, and eight regulars on one stat block', () => {
		const squad = archetypes.squads.find((s) => s.id === 'covenant-squad')!;
		const [sergeant, regulars, ...rest] = generateSquad(squad, 'squad', 0, data);
		expect(rest).toEqual([]);
		expect(sergeant!.count).toBe(1);
		expect(sergeant!.doc.wildCard).toBe(true);
		expect(sergeant!.doc.name).toMatch(/^Sergeant /);
		expect(regulars!.count).toBe(8);
		expect(regulars!.doc.wildCard).toBe(false);
		expect(regulars!.doc.name).toBe('Covenant regular');
	});

	it('makes every squad, within its numbers and the same from the same seed', () => {
		for (const squad of archetypes.squads)
			for (const seed of some.slice(0, 10)) {
				const made = generateSquad(squad, seed, 2, data);
				expect(made).toEqual(generateSquad(squad, seed, 2, data));
				made.forEach((m, i) => {
					const { count } = squad.members[i]!;
					const [low, high] = Array.isArray(count) ? count : [count, count];
					expect(m.count).toBeGreaterThanOrEqual(low);
					expect(m.count).toBeLessThanOrEqual(high);
				});
			}
	});
});

it('starts with the travel kit set down, so that it is no load in a fight', () => {
	const { doc } = make('rancher', 'radio hill', { kind: 'npc' });
	const { gear } = evaluate(doc, data.rules).burden;
	expect(gear.filter((g) => g.free === 'left').map((g) => g.name)).toEqual([
		'cold-weather kit',
		'pack, bedroll, mess kit and canteen',
		"three days' rations"
	]);
	// Every one of them is in the kit, so none is misspelled.
	for (const item of data.archetypes.pack) expect(data.archetypes.kit).toContain(item);
});
