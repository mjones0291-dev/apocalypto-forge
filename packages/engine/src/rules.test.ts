/** Each validator catches the break it is for, starting from Don Wulf's legal build in Section 16. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CompiledRuleset } from '@sw-char/data';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CharacterDoc, evaluate, Rules, torsoArmor, type Advance } from './index.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const rules = new Rules(
	JSON.parse(
		readFileSync(
			path.join(here, '..', '..', 'data', 'compiled', 'apocalypto-2046-v2.gm.json'),
			'utf8'
		)
	) as CompiledRuleset
);
const fixture = (name: string) =>
	CharacterDoc.parse(
		(
			parse(
				readFileSync(
					path.join(
						here,
						'..',
						'fixtures',
						name === 'hoppon' ? 'veterans' : 'section-16',
						`${name}.yaml`
					),
					'utf8'
				)
			) as {
				character: unknown;
			}
		).character
	);
const don = fixture('don-wulf');
const lars = fixture('lars-jorgenson');

type Ledger = Extract<CharacterDoc['build'], { mode: 'ledger' }>;
/** Don with his Advances replaced, or edited. */
function withAdvances(doc: CharacterDoc, edit: (a: Advance[]) => Advance[]): CharacterDoc {
	const b = structuredClone(doc.build) as Ledger;
	return { ...doc, build: { ...b, advances: edit(b.advances) } };
}
const codes = (doc: CharacterDoc, severity = 'error') =>
	evaluate(doc, rules)
		.issues.filter((i) => i.severity === severity)
		.map((i) => `${i.code}${i.at ? ` @${i.at}` : ''}`);

describe('Advances (SWADE p. 55)', () => {
	it('raises an attribute once per Rank', () => {
		// Advances 1 and 2 are both Novice.
		const doc = withAdvances(don, (a) => [a[0]!, { attribute: 'strength' }, ...a.slice(2)]);
		expect(codes(doc)).toContain('attribute-once-per-rank @Advance 2');
	});

	it('names the Advance an attribute raise clashes with, counting the 12th as Heroic', () => {
		const at = (n: number) =>
			evaluate(
				withAdvances(don, (a) => {
					const list = [...a];
					list.splice(n - 1, 0, { attribute: 'spirit' });
					return list;
				}),
				rules
			).issues.filter((i) => i.code === 'attribute-once-per-rank');
		expect(at(15)).toMatchObject([
			{
				at: 'Advance 15',
				message: 'Only one attribute raise per Rank: Advance 12 already raised Strength at Heroic.'
			}
		]);
		expect(at(17)).toEqual([]);
	});

	it('raises an attribute only every other Advance at Legendary', () => {
		const doc = withAdvances(don, (a) => [...a, { attribute: 'agility' }, { attribute: 'smarts' }]);
		expect(codes(doc)).toContain('attribute-every-other @Advance 18');
		expect(codes(doc)).not.toContain('attribute-every-other @Advance 17');
	});

	it('checks an Edge against the Rank it is taken at', () => {
		// Marksman (Seasoned) moved to Advance 2 (Novice).
		const doc = withAdvances(don, (a) => [a[0]!, a[4]!, a[2]!, a[3]!, a[1]!, ...a.slice(5)]);
		expect(codes(doc)).toContain('requirement @Advance 2');
	});

	it('checks an Edge against the traits at the time', () => {
		// Brawler (Strength d8, Vigor d8) as the first Advance: Vigor is d4.
		const doc = withAdvances(don, (a) => [{ edge: 'brawler' }, ...a.slice(0, 12), ...a.slice(13)]);
		expect(codes(doc)).toContain('requirement @Advance 1');
	});

	it('prices a skill Advance at one high raise or two low ones', () => {
		// Shooting d8 is at Don's Agility: a high raise; adding Stealth overspends.
		const over = withAdvances(don, (a) => [
			a[0]!,
			a[1]!,
			{ skills: ['shooting', 'stealth'] },
			...a.slice(3)
		]);
		expect(codes(over)).toContain('skill-advance @Advance 3');
		const same = withAdvances(don, (a) => [
			a[0]!,
			a[1]!,
			{ skills: ['stealth', 'stealth'] },
			...a.slice(3)
		]);
		expect(codes(same)).toContain('same-skill-twice @Advance 3');
		// Two further specializations of one skill are a whole Advance (Section 4), but not two alike.
		const specs = (...names: string[]) =>
			withAdvances(don, (a) => [
				a[0]!,
				a[1]!,
				{ skills: names.map((specialization) => ({ id: 'fighting', specialization })) },
				...a.slice(3)
			]);
		expect(codes(specs('Short Blade', 'Long Blade'))).not.toContain('same-skill-twice @Advance 3');
		expect(codes(specs('Short Blade', 'Short Blade'))).toContain('same-specialization @Advance 3');
		const under = withAdvances(don, (a) => [a[0]!, a[1]!, { skills: ['stealth'] }, ...a.slice(3)]);
		expect(codes(under, 'warning')).toContain('skill-advance @Advance 3');
	});

	it('refuses a banned Edge, with the reason', () => {
		const doc = withAdvances(don, (a) => [...a.slice(0, 15), { edge: 'soul-drain' }]);
		const ev = evaluate(doc, rules);
		const ban = ev.issues.find((i) => i.code === 'banned');
		expect(ban?.message).toMatch(/Soul Drain is not used/);
	});

	it('takes a creation-only Edge only at creation', () => {
		const doc = withAdvances(don, (a) => [
			...a.slice(0, 15),
			{ edge: 'knack', choice: 'Born on a Sunday' }
		]);
		expect(codes(doc)).toContain('creation-only @Advance 16');
	});
});

describe('creation (SWADE p. 16; Sections 4 and 5)', () => {
	it('counts skill and attribute points against the Hindrance points spent', () => {
		const b = structuredClone(don.build) as Ledger;
		b.creation.hindrancePoints = { attributes: 0, edges: 0, skills: 0 };
		const doc: CharacterDoc = { ...don, build: b };
		expect(codes(doc)).toEqual(
			expect.arrayContaining(['attribute-points @creation', 'skill-points @creation'])
		);
	});

	it('limits Hindrance points to what the Hindrances give', () => {
		const b = structuredClone(don.build) as Ledger;
		b.creation.hindrances = b.creation.hindrances.filter((h) => h.id !== 'secret');
		expect(codes({ ...don, build: b })).toContain('hindrance-points @creation');
	});

	it('takes the fifth core skill from Craft, Driving or Riding', () => {
		const b = structuredClone(don.build) as Ledger;
		b.creation.coreSkill = 'battle';
		expect(codes({ ...don, build: b })).toContain('core-skill @creation');
	});
});

describe('powers (Section 6)', () => {
	it('keeps powers to the background list and to Rank', () => {
		// Lars is a shaman: divination is the blessed's and the voodooist's only; zombie is Veteran.
		const doc = withAdvances(lars, (a) =>
			a.map((x, i) => (i === 6 ? { edge: 'new-powers', powers: ['divination', 'empathy'] } : x))
		);
		expect(codes(doc)).toEqual(
			expect.arrayContaining(['off-list @Advance 7', 'requirement @Advance 7'])
		);
	});

	it('holds a power that needs the GM until it is approved', () => {
		const anathema = fixture('anathema-vice');
		const ev = evaluate({ ...anathema, approvals: [] }, rules);
		expect(ev.ok).toBe(false);
		expect(ev.issues.filter((i) => i.severity === 'approval').map((i) => i.ref)).toEqual(
			expect.arrayContaining(['power:scrying', 'edge:been-to-the-crossroads'])
		);
	});

	it('holds each power of a Gifted player character until the GM agrees', () => {
		const b = structuredClone(don.build) as Ledger;
		b.creation.edges = [{ id: 'arcane-background', choice: 'gifted', powers: ['bolt'] }];
		const doc: CharacterDoc = { ...don, build: b, approvals: [] };
		const bolt = (d: CharacterDoc) =>
			evaluate(d, rules).issues.find((i) => i.code === 'gm-powers' && i.ref === 'power:bolt');
		expect(bolt(doc)?.severity).toBe('approval');
		const agreed = { ref: 'power:bolt', reason: 'Fey fire.' };
		expect(bolt({ ...doc, approvals: [agreed] })?.severity).toBe('info');
		expect(bolt({ ...doc, kind: 'npc' })?.severity).toBe('info');
	});

	it('refuses a Hindrance that repeats what the background brings', () => {
		const refused = (edge: string, hindrance: string) => {
			const b = structuredClone(don.build) as Ledger;
			b.creation.edges = [{ id: 'arcane-background', choice: edge, powers: [] }];
			b.creation.hindrances.push({ id: hindrance });
			return evaluate({ ...don, build: b }, rules).issues.some(
				(i) => i.severity === 'error' && i.ref === `hindrance:${hindrance}`
			);
		};
		expect(refused('witch', 'corruption')).toBe(true);
		expect(refused('voodooist', 'corruption')).toBe(false);
		expect(refused('voodooist', 'material-components')).toBe(true);
		expect(refused('witch', 'material-components')).toBe(false);
	});

	it('holds a Horror Companion Edge to the background the GM chose for it', () => {
		const status = (background: string, id: string, kind: CharacterDoc['kind'] = 'pc') => {
			const b = structuredClone(don.build) as Ledger;
			b.creation.edges = [{ id: 'arcane-background', choice: background, powers: ['banish'] }];
			b.advances[17] = { edge: id };
			return evaluate({ ...don, kind, build: b, approvals: [] }, rules)
				.issues.filter((i) => i.ref === `edge:${id}`)
				.map((i) => i.severity);
		};
		expect(status('blessed', 'mercy')).toEqual([]);
		expect(status('witch', 'mercy')).toContain('error');
		expect(status('shaman', 'this-house-is-clean')).toEqual([]);
		expect(status('witch', 'this-house-is-clean')).toContain('error');
		expect(status('witch', 'consort')).toEqual(['approval']);
		expect(status('gifted', 'sixth-sense')).toEqual(['approval']);
		expect(status('voodooist', 'forewarning')).toEqual([]);
	});

	it('gives 2 Power Points, not 5, for Power Points taken at Legendary (SWADE p. 47)', () => {
		const anathema = fixture('anathema-vice');
		const doc = withAdvances(anathema, (a) => [
			...a,
			{ edge: 'power-points' },
			{ edge: 'power-points' }
		]);
		const ev = evaluate(doc, rules);
		expect(ev.derived.arcane?.powerPoints).toBe(24);
		expect(codes(doc).filter((c) => c.startsWith('once-per-rank'))).toEqual([]);
	});

	it('takes Power Points once per Rank before Legendary', () => {
		const anathema = fixture('anathema-vice');
		const doc = withAdvances(anathema, (a) => [
			a[0]!,
			a[1]!,
			{ edge: 'power-points' },
			...a.slice(3)
		]);
		expect(codes(doc)).toContain('once-per-rank @Advance 3');
	});
});

describe('implants and armor', () => {
	it('warns past the Strain Limit and stops at the maximum (SFC p. 111)', () => {
		const jack = { id: 'data-jack', type: 'cyber' } as const;
		const over: CharacterDoc = { ...don, augmentations: [...don.augmentations, jack] };
		expect(codes(over, 'warning')).toContain('strain');
		expect(codes(over)).not.toContain('strain');
		const past: CharacterDoc = {
			...don,
			augmentations: [...don.augmentations, ...Array(5).fill(jack)]
		};
		expect(codes(past)).toContain('strain');
	});

	it('caps Skill Bonus at +2 to one skill (SFC p. 115)', () => {
		const bonus = { id: 'skill-bonus', choice: 'shooting', type: 'cyber' } as const;
		const sven = fixture('sven-gheit-martel');
		const two = { ...sven, augmentations: [bonus, bonus] };
		expect(codes(two)).not.toContain('max-ranks');
		expect(codes({ ...sven, augmentations: [bonus, bonus, bonus] })).toContain('max-ranks');
	});

	it('penalizes casting above 2 and 4 cyber Strain (Section 6)', () => {
		const sven = fixture('sven-gheit-martel');
		expect(evaluate(sven, rules).derived.implantPenalty).toBe(-1);
		const less = { ...sven, augmentations: sven.augmentations.filter((a) => a.id !== 'data-jack') };
		expect(evaluate(less, rules).derived.implantPenalty).toBe(-1);
		const two = {
			...sven,
			augmentations: sven.augmentations.filter((a) => a.id === 'attribute-increase')
		};
		expect(evaluate(two, rules).derived.implantPenalty).toBe(0);
	});

	it('layers armor: the best piece and half of one more (SWADE p. 92)', () => {
		const torso = (armor: number) => ({ name: 'x', armor, covers: ['torso'] });
		expect(torsoArmor([torso(4), torso(3)])).toBe(5);
		expect(torsoArmor([torso(2), torso(6), torso(4)])).toBe(8);
		expect(torsoArmor([{ name: 'helmet', armor: 4, covers: ['head'] }])).toBe(0);
	});

	it('counts only worn armor toward Toughness', () => {
		expect(evaluate({ ...don, worn: { armor: [] } }, rules).derived.toughness).toBe(10);
	});
});

describe('implant timing', () => {
	// Brawler (Vigor d8) moved to Advance 5, when Don's natural Vigor is d6.
	const early = (installed?: number) => {
		const doc = withAdvances(don, (a) => {
			const b = [...a];
			[b[4], b[12]] = [b[12]!, b[4]!];
			return b;
		});
		const boost = { id: 'attribute-increase', choice: 'vigor', type: 'biotech' } as const;
		return {
			...doc,
			augmentations: [
				...doc.augmentations,
				installed === undefined ? boost : { ...boost, installed }
			]
		};
	};

	it('counts an implant for requirements from when it went in', () => {
		expect(codes(early(0))).not.toContain('requirement @Advance 5');
		expect(codes(early(4))).not.toContain('requirement @Advance 5');
		expect(codes(early(5))).toContain('requirement @Advance 5');
	});

	it('counts an implant with no date only on the finished character', () => {
		expect(codes(early())).toContain('requirement @Advance 5');
		expect(evaluate(early(), rules).derived.attributes.vigor).toEqual({ die: 10 });
	});

	it('refuses an install date past the last Advance', () => {
		expect(codes(early(17))).toContain('installed');
	});
});

describe('Legendary Edges (SWADE p. 53)', () => {
	it('raises a Trait at d12 with Professional', () => {
		const doc = withAdvances(don, (a) => [...a, { edge: 'professional', choice: 'shooting' }]);
		const ev = evaluate(doc, rules);
		expect(ev.issues.filter((i) => i.severity === 'error')).toEqual([]);
		const shooting = ev.derived.skills.find((s) => s.id === 'shooting')!;
		expect(shooting.trait).toEqual({ die: 12, bonus: 1 });
	});

	it('raises an attribute with Professional, and Expert adds a step', () => {
		const doc = withAdvances(don, (a) => [
			...a.slice(0, 11),
			{ attribute: 'strength' },
			...a.slice(12),
			{ edge: 'professional', choice: 'strength' },
			{ edge: 'expert', choice: 'strength' }
		]);
		// Strength reaches d10 at Advance 12 in Don's build; this ledger needs d12 first.
		const b = doc.build as Ledger;
		b.creation.attributes.strength = 10;
		b.creation.attributes.agility = 6;
		const ev = evaluate(doc, rules);
		expect(ev.derived.attributes.strength).toEqual({ die: 12, bonus: 2 });
	});

	it('needs the Trait at its maximum, once per Trait, and Expert in the same Trait', () => {
		const notMax = withAdvances(don, (a) => [...a, { edge: 'professional', choice: 'fighting' }]);
		expect(codes(notMax)).toContain('not-at-maximum @Advance 17');
		const twice = withAdvances(don, (a) => [
			...a,
			{ edge: 'professional', choice: 'shooting' },
			{ edge: 'professional', choice: 'shooting' }
		]);
		expect(codes(twice)).toContain('same-choice @Advance 18');
		const expert = withAdvances(don, (a) => [
			...a,
			{ edge: 'professional', choice: 'shooting' },
			{ edge: 'expert', choice: 'battle' }
		]);
		expect(codes(expert)).toContain('improves @Advance 18');
	});
});

describe('Rank thresholds', () => {
	it('takes the 4th Advance at Seasoned (SWADE p. 55)', () => {
		// Marksman (Seasoned) as Advance 4, Spirit moved to Advance 5.
		const doc = withAdvances(don, (a) => [a[0]!, a[1]!, a[2]!, a[4]!, a[3]!, ...a.slice(5)]);
		expect(codes(doc)).toEqual([]);
	});
});

describe('NPC sheets', () => {
	const hoppon = fixture('hoppon');
	type Sheet = Extract<CharacterDoc['build'], { mode: 'sheet' }>;

	it('does not depend on the order the Edges are listed in', () => {
		const b = structuredClone(hoppon.build) as Sheet;
		b.edges.reverse();
		const issues = (d: CharacterDoc) =>
			evaluate(d, rules)
				.issues.map((i) => `${i.severity} ${i.code} ${i.message}`)
				.sort();
		expect(issues({ ...hoppon, build: b })).toEqual(issues(hoppon));
	});

	it('counts Power Points one per Rank first, then 2 each at Legendary', () => {
		const b = structuredClone(hoppon.build) as Sheet;
		b.advances = 18;
		b.edges = [...b.edges, ...Array(4).fill({ id: 'power-points' })];
		// Witch 10, four at +5 (Novice to Heroic), two at Legendary for +2 each.
		expect(evaluate({ ...hoppon, build: b }, rules).derived.arcane?.powerPoints).toBe(34);
	});
});
