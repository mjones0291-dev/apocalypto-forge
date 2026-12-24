import { describe, expect, it } from 'vitest';
import type { AttackOptions } from './matter.ts';
import { playerAsk, PlayerRequest } from './player.ts';
import { extra, joins, Table } from './test-table.ts';
import { playerView, replayWatched } from './watch.ts';

/** Two dice for where a Wound is: an arm. */
const injury = [1, 2];
const foe = { ...extra, wildCard: true, maxWounds: 3 };
function open(show = true) {
	const t = new Table(
		joins('Ada'),
		joins('Ben'),
		joins('SECRET Lord', {}, foe),
		joins('SECRET Spy', {}, foe)
	);
	t.do({ type: 'share', on: true });
	const unit = (n: string) => t.who(n).unit;
	t.do({
		type: 'deal',
		typed: {
			[unit('Ada')]: 'AS',
			[unit('SECRET Lord')]: 'KS',
			[unit('Ben')]: 'QS',
			[unit('SECRET Spy')]: 'JS'
		}
	});
	if (show) t.do({ type: 'show', who: [{ ids: [t.id('SECRET Lord')], name: 'the pale man' }] });
	return t;
}
const view = (t: Table, ...own: string[]) => playerView(replayWatched(t.steps), new Set(own));
const told = (t: Table, ...own: string[]) => view(t, ...own).deeds;
/** An attack with one die against 4, for a hit when `face` is 4 or more. */
const shoot = (
	t: Table,
	by: string,
	to: string,
	face: number,
	arm = 'M4|',
	options: Partial<AttackOptions> = {}
) => {
	const wild = t.who(by).profile.wildCard ? [2] : [];
	return t.roll(
		{ type: 'attack', by: [t.id(by)], arm, at: [{ id: t.id(to), tn: 4 }], options },
		face,
		...wild
	);
};
const end = (t: Table, who: string) =>
	t.do(
		playerAsk(replayWatched(t.steps), new Set([who]), t.id(who), PlayerRequest.parse({ do: 'end' }))
	);
const nowIs = (t: Table, ...own: string[]) =>
	view(t, ...own).turns.find((x) => x.now)?.who[0]!.name;

describe('what players are told of an attack', () => {
	it('is one entry, brought up to date, without a number or the weapon of a foe', () => {
		const t = open();
		shoot(t, 'SECRET Lord', 'Ada', 5);
		expect(told(t)).toEqual([
			{
				round: 1,
				text: 'The pale man shot at Ada',
				atMine: false,
				to: [{ name: 'Ada', mine: false, text: 'hit', open: true }]
			}
		]);
		t.roll({ type: 'damage', shots: [0] }, 7, 6);
		// The whole party is told what is coming, and nobody what is coming to a foe.
		expect(told(t, 'Ada')[0]).toMatchObject({ atMine: true, to: [{ text: 'hit; 13 damage' }] });
		expect(told(t, 'Ben')[0]).toMatchObject({ atMine: false, to: [{ text: 'hit; 13 damage' }] });
		t.roll({ type: 'take', shots: [0] }, ...injury);
		expect(told(t)[0]!.to).toEqual([
			{ name: 'Ada', mine: false, text: 'hit; 2 Wounds; Shaken', open: false }
		]);
		expect(told(t)).toHaveLength(1);
		expect(JSON.stringify(view(t, 'Ada').deeds)).not.toMatch(/SECRET|M4|Parry|Toughness/);
	});

	it('names the weapon of a player character, and never the Wounds of a foe', () => {
		const t = open();
		shoot(t, 'Ada', 'SECRET Lord', 5);
		t.roll({ type: 'damage', shots: [0] }, 7, 6);
		expect(told(t, 'Ada')[0]!.to[0]!.text).toBe('hit');
		t.roll({ type: 'take', shots: [0] }, ...injury);
		expect(told(t, 'Ada')).toMatchObject([
			{ text: 'Ada shot at the pale man with M4', to: [{ text: 'hit; Shaken' }] }
		]);
		// Shaken already, nothing more shows: nor is it said that there was no harm.
		shoot(t, 'Ada', 'SECRET Lord', 5);
		t.roll({ type: 'damage', shots: [0] }, 1, 1);
		t.roll({ type: 'take', shots: [0] });
		expect(told(t, 'Ada')[0]!.to[0]!.text).toBe('hit');
		t.do({ type: 'reveal', ids: [t.id('SECRET Lord')], what: ['wounds'] });
		shoot(t, 'Ada', 'SECRET Lord', 5);
		t.roll({ type: 'damage', shots: [0] }, 7, 2);
		t.roll({ type: 'take', shots: [0] }, ...injury);
		expect(told(t, 'Ada')[0]!.to[0]!.text).toBe('hit; 1 Wound');
	});

	it('tells two misses alike apart, and a reroll from another attack', () => {
		const t = open();
		shoot(t, 'SECRET Lord', 'Ada', 2);
		shoot(t, 'SECRET Lord', 'Ada', 2);
		expect(told(t).map((d) => d.to[0]!.text)).toEqual(['missed', 'missed']);
		t.roll({ type: 'reroll', roll: 0, paidBy: 'free' }, 5, 2);
		expect(told(t).map((d) => d.to[0]!.text)).toEqual(['hit', 'missed']);
	});

	it('is of someone unseen when the attacker is hidden, even once they are shown', () => {
		const t = open();
		shoot(t, 'SECRET Spy', 'Ada', 2, 'Hatchet|');
		expect(told(t)[0]!.text).toBe('Someone unseen attacked Ada');
		t.do({ type: 'show', who: [{ ids: [t.id('SECRET Spy')], name: 'the driver' }] });
		expect(told(t)[0]!.text).toBe('Someone unseen attacked Ada');
	});

	it('is nothing when it was done to someone hidden, for good', () => {
		const t = open();
		const before = view(t, 'Ada');
		shoot(t, 'SECRET Lord', 'SECRET Spy', 2);
		shoot(t, 'SECRET Spy', 'SECRET Spy', 2);
		expect(view(t, 'Ada')).toEqual(before);
		t.do({ type: 'show', who: [{ ids: [t.id('SECRET Spy')], name: 'the driver' }] });
		expect(told(t)).toEqual([]);
	});

	it('begins when players can follow, and goes back one round', () => {
		const t = open();
		t.do({ type: 'share', on: false });
		shoot(t, 'SECRET Lord', 'Ada', 5);
		t.do({ type: 'share', on: true });
		expect(told(t)).toEqual([]);
		t.roll({ type: 'waive', shots: [0] });
		expect(told(t)).toEqual([]);
		shoot(t, 'SECRET Lord', 'Ada', 2);
		const round = () => {
			while (t.fight.turns.length) t.do({ type: 'next' });
			t.deal();
		};
		round();
		expect(told(t).map((d) => d.round)).toEqual([1]);
		round();
		expect(told(t)).toEqual([]);
	});

	it('does not give a condition set by hand meanwhile as the work of the attack', () => {
		const t = open();
		shoot(t, 'SECRET Lord', 'Ada', 5);
		t.change('Ada', { prone: true });
		t.roll({ type: 'waive', shots: [0] });
		expect(told(t)[0]!.to[0]!).toMatchObject({ text: 'missed', open: false });
	});

	it('tells of a Finishing Move', () => {
		const t = open();
		t.change('Ada', { incapacitated: true });
		t.roll({ type: 'finish', by: t.id('SECRET Lord'), to: t.id('Ada'), arm: 'Hatchet|' });
		expect(told(t)).toMatchObject([
			{ text: 'The pale man finished off Ada', to: [{ text: '' }, { name: 'Ada', text: 'Dead' }] }
		]);
	});
});

describe('what players are told of other rolls', () => {
	it('is what came of a Test, a grapple or a recovery', () => {
		const t = open();
		t.roll(
			{
				type: 'check',
				who: [t.id('SECRET Lord')],
				as: 'test',
				trait: 'intimidation',
				to: t.id('Ada')
			},
			...[5, 2, 1, 2]
		);
		t.roll({ type: 'accept' });
		expect(told(t, 'Ada')[0]).toMatchObject({
			text: 'The pale man made a Test against Ada',
			atMine: true,
			to: [
				{ name: 'the pale man', text: 'success' },
				{ name: 'Ada', text: 'Distracted' }
			]
		});
		t.change('Ada', { shaken: true });
		t.roll({ type: 'check', who: [t.id('Ada')], as: 'unshake' }, 6, 1, 2);
		t.roll({ type: 'accept' });
		expect(told(t)[0]).toMatchObject({
			text: 'Ada tried to shake it off',
			to: [{ text: 'success; no longer Shaken' }]
		});
	});

	it('leaves out plain Trait rolls, and whether a foe lives', () => {
		const t = open();
		const roll = (as: 'trait' | 'incapacitated', who: string, ...dice: number[]) =>
			t.roll({ type: 'check', who: [t.id(who)], as, trait: 'athletics' }, ...dice);
		roll('trait', 'Ada', 3, 2);
		t.change('SECRET Lord', { incapacitated: true });
		roll('incapacitated', 'SECRET Lord', 3, 2);
		t.roll({ type: 'accept' });
		expect(told(t, 'Ada')).toEqual([]);
	});
});

describe('a player ending their turn', () => {
	it('ends it, and the next begins', () => {
		const t = open();
		expect(view(t, 'Ada').mine[0]!.turn).toBe('now');
		expect(view(t, 'Ben').mine[0]).not.toHaveProperty('turn');
		expect(() => end(t, 'Ben')).toThrow('It is not your turn.');
		end(t, 'Ada');
		expect(nowIs(t)).toBe('the pale man');
		expect(() => end(t, 'Ada')).toThrow('It is not your turn.');
	});

	it('is told to their party alone when someone hidden acts next', () => {
		const t = open(false);
		const before = view(t, 'Ben');
		end(t, 'Ada');
		expect(view(t, 'Ada').mine[0]!.turn).toBe('ended');
		expect(view(t, 'Ada').mine[0]!.uses).not.toContain('card');
		const { party, ...rest } = view(t, 'Ben');
		expect(party).toEqual(view(t, 'Ada').mine);
		expect({ ...rest, party: before.party }).toEqual(before);
		expect(() => end(t, 'Ada')).toThrow('You have ended your turn already.');
		expect(t.fight.units.find((u) => u.id === t.fight.turns[0])!.name).toBe('SECRET Lord');
	});

	it('never ends the turn of someone hidden, who has interrupted it or come after', () => {
		const spy = (t: Table) => t.who('SECRET Spy').unit;
		const t = open(false);
		t.do({ type: 'go', unit: spy(t) });
		shoot(t, 'SECRET Spy', 'SECRET Lord', 5);
		end(t, 'Ada');
		// The attack on the GM's table stays there.
		expect(t.fight.turns).toEqual([spy(t)]);
		expect(t.fight.matter).not.toBeNull();
		expect(t.fight.units.find((u) => u.name === 'Ada')!.done).toBe(true);

		const u = open(false);
		u.do({ type: 'next' });
		expect(view(u, 'Ada').mine[0]!.turn).toBe('now');
		const was = u.fight;
		end(u, 'Ada');
		expect(u.fight).toEqual(was);
		expect(view(u, 'Ada').mine[0]!.turn).toBe('ended');
	});

	it('waits for what is on the table', () => {
		const t = open();
		shoot(t, 'Ada', 'SECRET Lord', 5);
		expect(() => end(t, 'Ada')).toThrow('Roll your damage first.');
		t.roll({ type: 'damage', shots: [0], typed: [9] });
		expect(() => end(t, 'Ada')).toThrow(/still working something out/);
		t.roll({ type: 'waive', shots: [0] });
		end(t, 'Ada');
		expect(nowIs(t)).toBe('the pale man');
	});

	it('is for the GM when others act on the same card', () => {
		const t = open();
		t.do({ type: 'unit', ids: [t.id('Ben')], with: t.who('Ada').unit });
		expect(view(t, 'Ada').mine[0]!.turn).toBe('shared');
		expect(() => end(t, 'Ada')).toThrow(/the GM ends the turn/);
		expect(view(t, 'Ada', 'Ben').mine.map((m) => m.turn)).toEqual(['now', 'now']);
		t.change('Ben', { incapacitated: true, dead: true });
		expect(view(t, 'Ada').mine[0]!.turn).toBe('now');
	});

	it("does not let the GM's late press end the turn after it", () => {
		const t = open();
		const unit = t.who('Ada').unit;
		end(t, 'Ada');
		expect(() => t.do({ type: 'next', unit })).toThrow('Ada is not acting now.');
		expect(nowIs(t)).toBe('the pale man');
	});
});
