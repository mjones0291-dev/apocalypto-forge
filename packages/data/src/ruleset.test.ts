import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileRuleset, forAudience, type CompiledItem } from './compile.ts';
import { COMPILED_DIR, loadLayers, serialize } from './load.ts';
import { apocalypto2046v2, RULESETS } from './rulesets.ts';

const layers = loadLayers();
const { ruleset, errors, warnings } = compileRuleset(apocalypto2046v2, layers);
const byKey = new Map(ruleset.items.map((i) => [`${i.kind}:${i.id}`, i]));
const get = (kind: string, id: string) => byKey.get(`${kind}:${id}`) as CompiledItem | undefined;
const isBanned = (id: string) => ruleset.banned.some((b) => b.id === id);

describe('the Apocalypto 2026 v2.0 ruleset', () => {
	it('compiles with no errors or warnings', () => {
		expect(errors).toEqual([]);
		expect(warnings).toEqual([]);
	});

	it('matches the committed compiled files (run `pnpm --filter @sw-char/data build`)', () => {
		for (const rs of RULESETS) {
			const fresh = compileRuleset(rs, layers).ruleset;
			for (const audience of ['gm', 'player'] as const) {
				const file = path.join(COMPILED_DIR, `${rs.id}.${audience}.json`);
				expect(readFileSync(file, 'utf8'), file).toBe(serialize(forAudience(fresh, audience)));
			}
		}
	});

	it("has all of SWADE's Common Gear (pp. 67-68), at the Commonwealth's prices", () => {
		const common = ruleset.items.filter((i) => i.kind === 'gear' && i.source.book === 'SWADE');
		expect(common).toHaveLength(63);
		expect(common.filter((i) => i.kind === 'gear' && !i.cost).map((i) => i.name)).toEqual([]);
		expect(get('gear', 'crowbar')).toMatchObject({ weight: 2 });
	});

	it('gives players nothing GM-only', () => {
		const player = forAudience(ruleset, 'player');
		expect(player.items.every((i) => i.visibility === 'player')).toBe(true);
		expect(player.banned.every((b) => b.visibility === 'player')).toBe(true);
		// The bestiary's side of the rules: monstrous abilities, and the GM's sorcerers.
		expect(ruleset.items.filter((i) => i.kind === 'ability').length).toBeGreaterThan(30);
		expect(player.items.filter((i) => i.kind === 'ability')).toEqual([]);
		expect(get('arcane-background', 'black-magic')).toMatchObject({ visibility: 'gm' });
		expect(JSON.stringify(player)).not.toContain('black-magic');
	});

	// Everything Section 16's veterans and drafts are built from, and their natural open picks.
	const VETERANS: Record<string, string[]> = {
		skill: [
			'athletics',
			'battle',
			'driving',
			'faith',
			'fighting',
			'hacking',
			'healing',
			'intimidation',
			'language',
			'notice',
			'occult',
			'performance',
			'persuasion',
			'piloting',
			'repair',
			'riding',
			'science',
			'shooting',
			'spellcasting',
			'stealth',
			'survival',
			'thievery'
		],
		edge: [
			'ace',
			'alertness',
			'ambidextrous',
			'arcane-background',
			'artificer',
			'attractive',
			'been-to-the-crossroads',
			'brave',
			'brawler',
			'brawny',
			'bruiser',
			'champion',
			'combat-reflexes',
			'command',
			'command-presence',
			'crack-shot',
			'dodge',
			'double-tap',
			'familiar',
			'fleet-footed',
			'hard-to-kill',
			'healer',
			'hold-the-line',
			'holy-unholy-warrior',
			'inspire',
			'jack-of-all-trades',
			'level-headed',
			'luck',
			'marksman',
			'natural-leader',
			'new-powers',
			'power-points',
			'professional',
			'quick',
			'rapid-recharge',
			'rock-and-roll',
			'shadow-roads',
			'sidekick',
			'soldier',
			'thief'
		],
		hindrance: [
			'bad-eyes',
			'cant-swim',
			'clueless',
			'code-of-honor',
			'driven',
			'elderly',
			'heroic',
			'impulsive',
			'loyal',
			'mean',
			'mild-mannered',
			'obligation',
			'secret',
			'talisman',
			'vengeful',
			'vow',
			'wanted'
		],
		'arcane-background': ['blessed', 'shaman', 'voodooist', 'witch', 'gifted'],
		power: [
			'boost-lower-trait',
			'deflection',
			'detect-conceal-arcana',
			'empathy',
			'fury-of-the-petro-loa',
			'havoc',
			'healing',
			'holy-symbol',
			'protection',
			'puppet',
			'relief',
			'scrying',
			'seance',
			'shape-change',
			'sloth-speed',
			'smite',
			'speak-language',
			'teleport',
			'warriors-gift',
			'wilderness-walk',
			'zombie'
		],
		augmentation: [
			'adrenal-surge',
			'attribute-increase',
			'data-jack',
			'enhanced-hearing',
			'enhanced-vision',
			'skill-bonus',
			'targeting-system',
			'toughness'
		],
		weapon: [
			'aa-12-auto-shotgun',
			'asr-2022',
			'fn-fal',
			'fn-five-seven',
			'fn-p90',
			'hk-mp5a5',
			'm2022-battle-rifle',
			'm2022-handgun',
			'republic-aa-12',
			'republic-auto-shotgun',
			'republic-battle-rifle',
			'republic-handgun',
			'republic-subcompact'
		],
		armor: [
			'ceramic-inserts',
			'cloth-jacket',
			'kevlar-helmet',
			'kevlar-riding-jacket',
			'kevlar-vest',
			'large-shield',
			'republic-concealable-armor',
			'talos'
		]
	};

	for (const [kind, ids] of Object.entries(VETERANS)) {
		it(`has every ${kind} Section 16 uses`, () => {
			expect(ids.filter((id) => !get(kind, id))).toEqual([]);
		});
	}

	it('carries the Section 6 magic rulings', () => {
		const witch = get('arcane-background', 'witch')!;
		expect(witch.kind === 'arcane-background' && witch.powerList).toContain('teleport');
		const healing = get('power', 'healing')!;
		expect(
			healing.kind === 'power' && healing.modifiers.find((m) => m.id === 'greater-healing')
		).toMatchObject({ requirements: ['ab:blessed', 'rank>=veteran'] });
		expect(get('edge', 'holy-unholy-warrior')!.requirements).toContain(
			'ab:blessed | ab:shaman | ab:voodooist'
		);
		for (const ab of ['magic', 'miracles', 'psionics', 'weird-science'])
			expect(isBanned(ab)).toBe(true);
		// The skills only a banned background rolls go with it; the five's own stay.
		for (const s of ['psionics', 'weird-science']) expect(get('skill', s)).toBeUndefined();
		for (const s of ['faith', 'focus', 'spellcasting']) expect(get('skill', s)).toBeDefined();
	});

	it('carries the Section 4 and 5 rulings', () => {
		expect(get('skill', 'common-knowledge')).toBeUndefined();
		expect(get('skill', 'shooting')).toMatchObject({
			specialized: true,
			specializations: expect.arrayContaining(['Support Weapons', 'Aircraft Weapons', 'Bow'])
		});
		expect(get('skill', 'piloting')).toMatchObject({
			specializations: ['Rotary', 'Fixed Wing', 'Drones']
		});
		expect(get('skill', 'repair')).toMatchObject({
			specializations: ['Weapons', 'Engines', 'Electrical', 'Electronics']
		});
		expect(get('edge', 'quick-draw')).toMatchObject({ layer: 'apoc-2046-v2.0' });
		for (const id of [
			'soul-drain',
			'agent',
			'duelist',
			'quick-draw-dlww',
			'whateley-blood',
			'wichita-witch'
		])
			expect(isBanned(id), id).toBe(true);
		expect(get('edge', 'cyborg')).toMatchObject({ access: 'gm' });
		expect(get('edge', 'cyber-samurai')).toMatchObject({ access: 'gm' });
		expect(get('edge', 'cyber-tolerant')).toMatchObject({ access: 'open' });
	});

	it('carries the GM rulings of 22 December 2026', () => {
		for (const id of [
			'mcgyver',
			'beast-bond',
			'beast-master',
			'chi',
			'rich',
			'filthy-rich',
			'tale-teller',
			'devils-touch',
			'doubting-thomas',
			'cyber-side-effect',
			'night-terrors-hc',
			'suppress-transformation',
			'resurrection'
		])
			expect(isBanned(id), id).toBe(true);
		// What shares a name with something cut stays.
		expect(get('edge', 'devils-touch-apoc')).toMatchObject({ access: 'open' });
		expect(get('hindrance', 'night-terrors')).toMatchObject({ access: 'open' });
		expect(get('hindrance', 'cursed')).toMatchObject({ name: 'Cursed', access: 'open' });
		expect(get('hindrance', 'cursed-hc')).toMatchObject({
			name: 'Cursed (Dark Power)',
			access: 'gm',
			requirements: []
		});
		for (const id of ['harrowed', 'right-hand-of-the-devil', 'aristocrat'])
			expect(get('edge', id), id).toMatchObject({ access: 'gm' });
		for (const id of ['cyber-resistant', 'cyber-sensitive'])
			expect(get('hindrance', id), id).toMatchObject({ access: 'gm' });
	});

	// Only an Edge brings an NPC along: both stay open, and a sidekick need not start as a Novice.
	it('lets a sidekick start with 10 Advances, and keeps Followers', () => {
		const sidekick = get('edge', 'sidekick');
		expect(sidekick).toMatchObject({ access: 'open' });
		expect(sidekick?.summary).toContain('10 Advances');
		expect(sidekick?.summary).not.toContain('Novice');
		expect(get('edge', 'followers')).toMatchObject({ access: 'open' });
	});

	// Who may take each Horror Companion Edge: the GM's decisions of 22 December 2026.
	it.each([
		['relentless', 'open', ['rank>=novice', 'spirit>=d8']],
		['courage', 'open', ['rank>=seasoned', 'edge:command', 'skill:persuasion>=d8']],
		['monster-hunter', 'open', ['rank>=seasoned', 'spirit>=d6']],
		['silent-caster', 'open', ['rank>=novice', 'ab:any', 'skill:occult>=d8']],
		['tower-of-will', 'open', ['rank>=seasoned', 'ab:any', 'smarts>=d8']],
		['favored-power', 'open', ['rank>=seasoned', 'ab:witch', 'arcane>=d8']],
		['the-witching-hour', 'open', ['rank>=seasoned', 'ab:witch']],
		['consort', 'gm', ['rank>=veteran', 'ab:witch']],
		['aura-of-courage', 'open', ['rank>=novice', 'ab:blessed', 'spirit>=d8']],
		['mercy', 'open', ['rank>=novice', 'ab:blessed']],
		[
			'this-house-is-clean',
			'open',
			['rank>=seasoned', 'ab:blessed | ab:shaman | ab:voodooist', 'power:banish']
		],
		['spirit-friend', 'gm', ['rank>=novice', 'ab:shaman']],
		['forewarning', 'open', ['rank>=seasoned', 'ab:voodooist']],
		['sixth-sense', 'gm', ['rank>=veteran', 'ab:gifted']],
		['visions', 'gm', ['rank>=novice']],
		['hells-wrath', 'open', ['rank>=seasoned', 'ab:black-magic']],
		['infernal-armor', 'open', ['rank>=novice', 'ab:black-magic']]
	])('gives %s to the characters the GM chose', (id, access, requirements) => {
		expect(get('edge', id)).toMatchObject({ layer: 'hc', access, requirements });
	});

	it('uses no other Horror Companion Edge, and hides the black magicians’ two from players', () => {
		expect(ruleset.items.filter((i) => i.kind === 'edge' && i.layer === 'hc')).toHaveLength(17);
		for (const id of [
			'veteran-of-the-dark-world',
			'scream-queen-king',
			'final-girl-guy',
			'scan',
			'universal-ward',
			'eldritch-inspiration',
			'chemist',
			'discerning',
			'aggravated-damage',
			'fear-2',
			'old',
			'savagery'
		])
			expect(isBanned(id), id).toBe(true);
		const player = JSON.stringify(forAudience(ruleset, 'player'));
		expect(player).toContain('"tower-of-will"');
		expect(player).not.toMatch(/hells-wrath|infernal-armor|Hell's Wrath|Infernal Armor/);
	});

	it('describes nothing in Deadlands terms this setting does not use', () => {
		const words = /fear level|manitou|huckster|gizmo|infernal device|whateley|ghost rock/i;
		expect(ruleset.items.filter((i) => words.test(i.summary)).map((i) => i.id)).toEqual([]);
	});

	it('limits divination to the blessed and voodooists, and lists no Open Portal (Section 6)', () => {
		const list = (id: string) => {
			const ab = get('arcane-background', id)!;
			return ab.kind === 'arcane-background' && Array.isArray(ab.powerList) ? ab.powerList : [];
		};
		expect(list('blessed')).toContain('divination');
		expect(list('voodooist')).toContain('divination');
		expect(list('shaman')).not.toContain('divination');
		expect(list('witch')).not.toContain('divination');
		for (const ab of ['blessed', 'shaman', 'voodooist', 'witch'])
			expect(list(ab), ab).not.toContain('open-portal');
		expect(isBanned('open-portal')).toBe(true);
	});

	// Section 6's Arcane Background table: skill, starting powers, starting Power Points.
	it.each([
		['gifted', 'focus', 1, 15],
		['blessed', 'faith', 3, 15],
		['shaman', 'faith', 2, 15],
		['voodooist', 'faith', 2, 15],
		['witch', 'spellcasting', 3, 10]
	])('gives %s the Section 6 numbers', (id, skill, startingPowers, startingPp) => {
		expect(get('arcane-background', id)).toMatchObject({ skill, startingPowers, startingPp });
	});

	describe('vehicles', () => {
		const kinds = ['vehicle-frame', 'locomotion', 'vehicle-mod', 'vehicle-weapon', 'vehicle-load'];
		const files = [ruleset, forAudience(ruleset, 'player')];

		it('has one frame for every Size from 1 to 20 (SFC p. 165)', () => {
			const frames = ruleset.items.filter((i) => i.kind === 'vehicle-frame');
			for (let size = 1; size <= 20; size++)
				expect(
					frames.filter((f) => f.minSize <= size && size <= f.maxSize),
					`${size}`
				).toHaveLength(1);
		});

		it('has every table entry, and gives players the same ones as the GM', () => {
			for (const file of files)
				expect(kinds.map((k) => file.items.filter((i) => i.kind === k).length)).toEqual([
					4, 8, 41, 30, 8
				]);
		});

		// The GM ruled on 28 December 2026 that nobody, the GM included, sees what is not allowed.
		it('names no technology the GM has not allowed, in either file', () => {
			for (const file of files) {
				const high = file.items.filter((i) => i.kind === 'vehicle-mod' && i.dev > 1);
				expect(high.map((i) => i.id)).toEqual(['artificial-intelligence']);
				const all = JSON.stringify(file);
				expect(all).not.toMatch(/reactor|entangled comms|anti-teleportation|nanomachine/i);
				const text = JSON.stringify(
					[...file.items, ...file.banned].filter((i) => kinds.includes(i.kind))
				);
				expect(text).not.toMatch(/\bshields?\b|laser\b(?!-guided)|\bion\b|particle|gravity|dev i/i);
				expect(file.banned.filter((b) => kinds.includes(b.kind))).toEqual([]);
			}
		});

		it('lists AI and Coral Phoenix weapons for all, with the GM to agree', () => {
			const gm = ruleset.items.filter((i) => kinds.includes(i.kind) && i.access === 'gm');
			expect(gm.map((i) => i.id).sort()).toEqual([
				'artificial-intelligence',
				'cp-2022-drones',
				'cp-50-caliber',
				'cp-70mm-rocket',
				'cp-70mm-rocket-vertical',
				'cp-grenade-launcher',
				'cp-minigun',
				'load-grenade-launcher',
				'load-rockets'
			]);
		});

		it('halves only the Mods of the six areas', () => {
			const areas = ruleset.items.flatMap((i) =>
				i.kind === 'vehicle-mod' && i.area ? [[i.id, i.area]] : []
			);
			expect(Object.fromEntries(areas)).toEqual({
				'stealth-system': 'stealth',
				handling: 'flight-controls',
				'increased-speed': 'propulsion',
				'four-wheel-drive': 'propulsion',
				amphibious: 'propulsion',
				boosters: 'propulsion',
				'artificial-intelligence': 'ai',
				armor: 'armor',
				toughness: 'toughness'
			});
		});

		it("uses the campaign's own weapons, and gives no gun Point Defense", () => {
			expect(get('vehicle-weapon', 'mg-heavy')).toMatchObject({ damage: '2d10', shots: 200 });
			expect(get('vehicle-weapon', 'minigun')).toMatchObject({ replacedBy: ['cp-minigun'] });
			expect(get('vehicle-mod', 'comms')?.summary).toMatch(/shortwave/i);
			expect(get('augmentation', 'comms')?.summary).not.toMatch(/shortwave/i);
			const guns = ruleset.items.filter((i) => i.kind === 'vehicle-weapon');
			expect(JSON.stringify(guns)).not.toMatch(/point defense/i);
		});
	});

	// Strain values Section 16's veterans add up.
	it.each([
		['toughness', 1],
		['adrenal-surge', 2],
		['enhanced-vision', 1],
		['enhanced-hearing', 1],
		['attribute-increase', 2],
		['skill-bonus', 1],
		['data-jack', 1]
	])('costs %s %i Strain', (id, strain) => {
		expect(get('augmentation', id)).toMatchObject({ strain });
	});
});
