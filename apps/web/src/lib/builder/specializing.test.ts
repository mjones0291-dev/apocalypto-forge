import { CharacterDoc, evaluate, stepOptions, type Advance } from '@sw-char/engine';
import { describe, expect, it } from 'vitest';
import { rules } from '#lib/server/ruleset.ts';
import { listed, raiseField, startOf, type SkillRaise } from './specializing.ts';

type Held = { id: string; die: number; specializations?: string[] };

/** A character with these skills at creation, whose one Advance is these raises. */
function build(skills: Held[], raises: SkillRaise[], kind = 'pc') {
	const advances: Advance[] = [{ skills: raises }];
	return CharacterDoc.parse({
		schema: 1,
		ruleset: 'apocalypto-2046-v2',
		name: 'Test',
		kind,
		wildCard: true,
		targetAdvances: 1,
		build: {
			mode: 'ledger',
			creation: {
				attributes: { agility: 10, smarts: 10, spirit: 6, strength: 6, vigor: 6 },
				coreSkill: 'riding',
				skills
			},
			advances
		}
	});
}
const field = (skills: Held[], raises: SkillRaise[], i = 0, kind = 'pc') =>
	raiseField(stepOptions(build(skills, raises, kind), rules)[1]!, raises, i, rules);
/** What the Advance itself gets wrong: creation here is not paid for. */
const problems = (doc: CharacterDoc) =>
	evaluate(doc, rules)
		.issues.filter((x) => x.at === 'Advance 1' && x.severity === 'error')
		.map((x) => x.message);
const names = (f: ReturnType<typeof field>) => f?.choices.map((c) => c.name);

const specialized = rules.all('skill').filter((s) => s.specialized);

describe('every specialized skill can be changed in an Advance', () => {
	it('covers the skills of Section 4', () => {
		expect(specialized.map((s) => s.id).sort()).toEqual([
			'craft',
			'electronics',
			'fighting',
			'piloting',
			'repair',
			'science',
			'shooting'
		]);
	});

	for (const s of specialized) {
		const list = s.specializations ?? [];
		const first = list[0] ?? 'farming';
		const held = [{ id: s.id, die: 6, specializations: [first] }];

		it(`${s.name}, new`, () => {
			for (const raise of [s.id, { id: s.id, specialization: first }]) {
				const f = field([], [raise])!;
				expect(f.isNew).toBe(true);
				expect(names(f)).toEqual(list);
				expect(f.words).toBe(list.length ? undefined : raise === s.id ? '' : first);
			}
		});

		it(`${s.name}, held: its die`, () => {
			const f = field(held, [s.id])!;
			expect(f.value).toBe('die');
			expect(names(f)).toEqual([
				'Raise to d8',
				...(list.length ? list.slice(1).map((x) => `Add ${x}`) : ['Add a specialization'])
			]);
			expect(f.words).toBeUndefined();
			expect(f.choices.every((c) => !c.disabled)).toBe(true);
		});

		it(`${s.name}, held: a further specialization`, () => {
			const second = list[1] ?? 'smithing';
			const f = field(held, [{ id: s.id, specialization: second }])!;
			expect(f.choices.find((c) => c.key === f.value)).toBeDefined();
			expect(names(f)).toContain('Raise to d8');
			expect(f.words).toBe(list.length ? undefined : second);
			expect(f.choices.every((c) => !c.disabled)).toBe(true);
		});

		it(`${s.name}: what is offered is legal`, () => {
			const f = field(held, [s.id, 'notice'])!;
			const open = f.choices.filter((c) => !c.disabled && c.key !== 'words');
			expect(open.length).toBeGreaterThan(0);
			for (const c of open) expect(problems(build(held, [c.raise, 'notice'])), c.name).toEqual([]);
		});
	}
});

describe('what a raise can be changed to', () => {
	const repair = { id: 'repair', die: 6, specializations: ['Engines'] };

	it("lets Waylon's fifth Advance buy a Repair specialization instead of the die", () => {
		const raises: SkillRaise[] = [{ id: 'piloting', specialization: 'Rotary' }, 'repair'];
		expect(names(field([repair], raises, 1))).toEqual([
			'Raise to d8',
			'Add Weapons',
			'Add Electrical',
			'Add Electronics'
		]);
	});

	it('leaves out nothing but what is already had, and shuts what does not fit', () => {
		// At d10, as high as Smarts, a step of the die is the whole Advance.
		const f = field(
			[{ ...repair, die: 10 }],
			[{ id: 'repair', specialization: 'Weapons' }, 'notice']
		)!;
		expect(f.choices.filter((c) => c.disabled).map((c) => c.name)).toEqual(['Raise to d12']);
		const two: SkillRaise[] = [
			{ id: 'repair', specialization: 'Weapons' },
			{ id: 'repair', specialization: 'Electrical' }
		];
		expect(
			field([repair], two)!
				.choices.filter((c) => !c.disabled)
				.map((c) => c.name)
		).toEqual(['Add Weapons', 'Add Electronics']);
	});

	it('leaves every way out of a choice that breaks a rule', () => {
		const f = field([repair], [{ id: 'repair', specialization: 'Engines' }])!;
		expect(f.value).toBe('spec:Engines');
		expect(f.choices.every((c) => !c.disabled)).toBe(true);
	});

	it('shows a saved specialization the rules do not list', () => {
		expect(names(field([], [{ id: 'repair', specialization: 'Boats' }]))).toContain('Boats');
		expect(names(field([repair], [{ id: 'repair', specialization: 'Boats' }]))).toContain(
			'Add Boats'
		);
		expect(listed(['Weapons', 'Engines'], ['Engines', 'Boats'])).toEqual([
			'Weapons',
			'Engines',
			'Boats'
		]);
	});

	it('lets an NPC break the rule', () => {
		const f = field([{ ...repair, die: 10 }], ['repair', 'notice'], 0, 'npc')!;
		expect(f.choices.every((c) => !c.disabled)).toBe(true);
	});

	it('has nothing for a skill that stays broad', () => {
		expect(field([], ['healing'])).toBeUndefined();
	});
});

describe('where a skill not taken at creation comes in', () => {
	const start = (id: string, skills: Held[], raises: SkillRaise[]) => {
		const doc = build(skills, raises);
		return startOf(id, [{ skills: raises }], stepOptions(doc, rules), rules);
	};

	for (const s of specialized)
		it(`${s.name}: its first specialization can be changed`, () => {
			const first = s.specializations?.[0] ?? 'farming';
			const next = s.specializations?.at(-1) ?? 'smithing';
			for (const raise of [s.id, { id: s.id, specialization: first }]) {
				const at = start(s.id, [], ['notice', raise])!;
				expect(at.n).toBe(1);
				expect(names(at.field)).toEqual(s.specializations ?? []);
				expect(at.becomes({ id: s.id, specialization: next })).toEqual({
					skills: ['notice', { id: s.id, specialization: next }]
				});
			}
		});

	it('is nowhere for a skill had at creation, not had, or broad', () => {
		const repair = { id: 'repair', die: 6, specializations: ['Engines'] };
		expect(start('repair', [repair], ['repair'])).toBeUndefined();
		expect(start('piloting', [repair], ['repair'])).toBeUndefined();
		expect(start('healing', [], ['healing'])).toBeUndefined();
	});
});
