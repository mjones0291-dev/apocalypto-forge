import { describe, expect, it } from 'vitest';
import type { SessionUser } from './auth.ts';
import { bestiaryEntry } from './bestiary.ts';
import { CharacterError, createCharacter, setVisibility } from './characters.ts';
import { openDb } from './db.ts';
import {
	actInFight,
	createFight,
	fightSince,
	getFight,
	MovedOn,
	type FightRequest,
	type Who
} from './fights.ts';
import { liveFight, playInFight, Stale, watchersOf } from './live.ts';
import { savedState } from './play.ts';
import { veteran } from './veterans.ts';

const user = (id: string, role: 'gm' | 'player'): SessionUser => ({
	id,
	username: id,
	displayName: id,
	role
});
const gm = user('gm', 'gm');
const will = user('will', 'player');
const ann = user('ann', 'player');

/** Don Wulf is Will's, Waylon is Ann's; a sergeant and four regulars wait in ambush. */
function table() {
	const db = openDb(':memory:');
	const add = db.prepare(
		"INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'x', ?, 0)"
	);
	for (const u of [gm, will, ann]) add.run(u.id, u.username, u.displayName, u.role);
	const make = (u: SessionUser, id: string) =>
		createCharacter(db, u, veteran(id)!.doc, { veteran: id });
	const don = make(will, 'don-wulf');
	const waylon = make(ann, 'waylon-hamrick');
	const beast = (id: string, name: string) =>
		createCharacter(db, gm, { ...bestiaryEntry(id)!.doc, name, notes: 'SECRET notes' });
	const sergeant = beast('covenant-sergeant', 'SECRET Sergeant');
	const regular = beast('covenant-regular', 'SECRET Regular');
	const start = (name: string, ...who: Who[]) => createFight(db, gm, name, who);
	const act = (id: string, ask: FightRequest) =>
		actInFight(db, gm, id, getFight(db, gm, id).revision, ask);
	const idOf = (id: string, name: string) =>
		getFight(db, gm, id).fight.combatants.find((c) => c.name.includes(name))!.id;
	const hero = (characterId: string): Who => ({ characterId, count: 1, side: 'heroes' });
	const ambush = () =>
		start(
			'SECRET ambush',
			hero(don),
			hero(waylon),
			{ characterId: sergeant, count: 1, side: 'foes' },
			{ characterId: regular, count: 4, side: 'foes' }
		);
	const names = (u: SessionUser) =>
		liveFight(db, u).view?.turns.flatMap((t) => t.who.map((c) => c.name));
	return { db, don, waylon, start, act, idOf, hero, ambush, names };
}
const status = (work: () => unknown) => {
	try {
		work();
	} catch (err) {
		if (err instanceof CharacterError) return err.status;
		throw err;
	}
	return undefined;
};

describe('the fight as players follow it', () => {
	it('is there only while the GM shares it and it is open', () => {
		const { db, act, ambush } = table();
		const none = liveFight(db, will);
		expect(none.view).toBeNull();
		const id = ambush();
		expect(liveFight(db, will)).toEqual(none);
		act(id, { type: 'share', on: true });
		expect(liveFight(db, will).view).not.toBeNull();
		act(id, { type: 'share', on: false });
		expect(liveFight(db, will)).toEqual(none);
		act(id, { type: 'undo' });
		expect(liveFight(db, will).view).not.toBeNull();
		act(id, { type: 'end' });
		expect(liveFight(db, will)).toEqual(none);
	});

	it("holds nothing of the GM's, whatever has happened", () => {
		const { db, act, idOf, ambush, names } = table();
		const id = ambush();
		act(id, { type: 'share', on: true });
		act(id, { type: 'deal' });
		act(id, { type: 'note', text: 'SECRET note' });
		act(id, { type: 'rename', id: idOf(id, 'Regular 2'), name: 'SECRET Regular 2, the spy' });
		act(id, {
			type: 'change',
			id: idOf(id, 'Sergeant'),
			patch: { conditions: [{ name: 'SECRET poison' }], wounds: 1 }
		});
		expect(names(will)).toHaveLength(2);
		const { fight } = getFight(db, gm, id);
		for (const u of [will, ann, gm]) {
			const sent = JSON.stringify(liveFight(db, u));
			expect(sent).not.toMatch(/SECRET/);
			for (const c of fight.combatants)
				if (!c.shown) expect(sent).not.toMatch(new RegExp(`${c.id}|${c.unit}|${c.characterId}`));
		}
		act(id, {
			type: 'show',
			who: [
				{ ids: [idOf(id, 'Sergeant')], name: 'a big man' },
				{ ids: fight.combatants.filter((c) => /Regular/.test(c.name)).map((c) => c.id) }
			]
		});
		expect(names(will)!.sort()).toEqual(
			['Don Wulf', 'Foe 1', 'Foe 2', 'Foe 3', 'Foe 4', 'Waylon Hamrick', 'a big man'].sort()
		);
		expect(JSON.stringify(liveFight(db, will))).not.toMatch(/SECRET/);
	});

	it('gives each player the whole party in full, and only their own to act with', () => {
		const { db, don, waylon, act, ambush } = table();
		act(ambush(), { type: 'share', on: true });
		const mine = (u: SessionUser) => liveFight(db, u).view!.mine.map((m) => m.characterId);
		expect(mine(will)).toEqual([don]);
		expect(mine(ann)).toEqual([waylon]);
		// The GM sees what a player with nobody in it would.
		expect(mine(gm)).toEqual([]);
		const party = (u: SessionUser) => liveFight(db, u).view!.party.map((m) => m.characterId);
		expect(party(will)).toEqual([waylon]);
		expect(liveFight(db, will).view!.party).toEqual(liveFight(db, ann).view!.mine);
		expect(party(gm)).toEqual([don, waylon]);
		// Only their own can be acted with, and a sheet is opened only once it is shared.
		expect(Object.keys(liveFight(db, will).stamps)).toHaveLength(1);
		expect(liveFight(db, will).sheets).toEqual([]);
		setVisibility(db, ann, waylon, 'party');
		expect(liveFight(db, will).sheets).toEqual([waylon]);
	});

	it('shows the GM just what each player sees', () => {
		const { db, act, idOf, ambush } = table();
		const id = ambush();
		expect(watchersOf(db, gm, id)).toEqual([
			{ id: 'ann', name: 'ann', characters: ['Waylon Hamrick'] },
			{ id: 'will', name: 'will', characters: ['Don Wulf'] }
		]);
		const early = liveFight(db, gm, id, 'will');
		expect(early).toMatchObject({ follows: false, view: { mine: [{ name: 'Don Wulf' }] } });
		act(id, { type: 'share', on: true });
		act(id, { type: 'deal' });
		act(id, { type: 'change', id: idOf(id, 'Waylon'), patch: { wounds: 1 } });
		for (const u of [will, ann]) {
			const { key, follows, ...seen } = liveFight(db, gm, id, u.id);
			const { key: own, ...theirs } = liveFight(db, u);
			expect(seen).toEqual(theirs);
			expect([key, follows]).toEqual([own, true]);
		}
		expect(status(() => liveFight(db, will, id, 'ann'))).toBe(403);
		expect(status(() => watchersOf(db, will, id))).toBe(403);
	});

	it('has a new key for what a player can see, and the same one for what they cannot', () => {
		const { db, act, idOf, ambush } = table();
		const id = ambush();
		act(id, { type: 'share', on: true });
		const { key } = liveFight(db, will);
		act(id, { type: 'change', id: idOf(id, 'Sergeant'), patch: { shaken: true } });
		act(id, { type: 'note', text: 'They wait.' });
		act(id, { type: 'pool', n: 7 });
		act(id, { type: 'leave', ids: [idOf(id, 'Regular 4')] });
		expect(liveFight(db, will).key).toBe(key);
		// Ann is told that Will has fewer Bennies: they are of one party.
		const hers = liveFight(db, ann).key;
		act(id, { type: 'change', id: idOf(id, 'Don'), patch: { bennies: 0 } });
		expect(liveFight(db, ann).key).not.toBe(hers);
		expect(liveFight(db, will).key).not.toBe(key);
	});

	it('is the one with their character in it, or else the newest', () => {
		const { db, don, waylon, start, hero, act, names } = table();
		const his = start('one', hero(don));
		const hers = start('two', hero(waylon));
		db.prepare('UPDATE fights SET created_at = 1 WHERE id = ?').run(his);
		for (const id of [his, hers]) act(id, { type: 'share', on: true });
		expect(names(will)).toEqual(['Don Wulf']);
		expect(names(ann)).toEqual(['Waylon Hamrick']);
		expect(names(gm)).toEqual(['Waylon Hamrick']);
	});

	it('can be looked at beforehand by the GM alone', () => {
		const { db, ambush, act } = table();
		const id = ambush();
		expect(liveFight(db, gm, id).view!.turns).toHaveLength(2);
		expect(status(() => liveFight(db, will, id))).toBe(403);
		expect(status(() => liveFight(db, gm, 'no such'))).toBe(404);
		act(id, { type: 'end' });
		expect(status(() => liveFight(db, gm, id))).toBe(404);
	});

	it('opens for a fight begun before players could watch, with its foes hidden', () => {
		const { db, act, ambush, names } = table();
		const id = ambush();
		const rows = db
			.prepare('SELECT seq, step FROM fight_steps WHERE fight_id = ?')
			.all(id) as unknown as { seq: number; step: string }[];
		for (const r of rows) {
			const step = JSON.parse(r.step);
			for (const c of step.combatants ?? []) for (const k of ['shown', 'reveal']) delete c[k];
			db.prepare('UPDATE fight_steps SET step = ? WHERE fight_id = ? AND seq = ?').run(
				JSON.stringify(step),
				id,
				r.seq
			);
		}
		act(id, { type: 'share', on: true });
		expect(names(will)!.sort()).toEqual(['Don Wulf', 'Waylon Hamrick']);
	});
});

describe('players acting in a fight', () => {
	const story = { do: 'benny', on: 'story', why: 'luck' };
	/** The ambush, followed by players, with Don Shaken; and Will acting for Don. */
	function open() {
		const t = table();
		const id = t.ambush();
		t.act(id, { type: 'share', on: true });
		t.act(id, { type: 'deal' });
		const don = t.idOf(id, 'Don');
		t.act(id, { type: 'change', id: don, patch: { shaken: true, bennies: 3 } });
		const stamp = (u = will, who = don) => liveFight(t.db, u).stamps[who];
		const play = (ask: unknown, u = will, who = don) =>
			playInFight(t.db, u, who, stamp(u, who), ask);
		const state = (name: string) =>
			getFight(t.db, gm, id).fight.combatants.find((c) => c.name.includes(name))!.state;
		return { ...t, id, donIn: don, stamp, play, state };
	}
	const message = (work: () => unknown) => {
		try {
			work();
		} catch (err) {
			if (err instanceof CharacterError) return `${err.status} ${err.message}`;
			throw err;
		}
		return undefined;
	};

	it('changes the fight and the character at once, says who did it, and the GM undoes it', () => {
		const { db, don, id, play, state, act } = open();
		const before = savedState(db, don);
		const live = play({ do: 'benny', on: 'shaken' });
		expect(live.view!.mine[0]!.state).toMatchObject({ shaken: false, bennies: 2 });
		expect(state('Don')).toMatchObject({ shaken: false, bennies: 2 });
		expect(savedState(db, don)).not.toBe(before);
		expect(getFight(db, gm, id).log.at(-1)).toMatchObject({ by: 'will' });
		act(id, { type: 'undo' });
		expect(state('Don')).toMatchObject({ shaken: true, bennies: 3 });
		expect(savedState(db, don)).toBe(before);
	});

	it('does nothing twice, nor to a character that is no longer as it was', () => {
		// The turn that goes on below is neither from Don nor to him.
		const others = () => {
			for (;;) {
				const t = open();
				const acting = () => {
					const { fight } = getFight(t.db, gm, t.id);
					return fight.combatants.some((c) => c.id === t.donIn && fight.turns.includes(c.unit));
				};
				const first = acting();
				t.act(t.id, { type: 'next' });
				const second = acting();
				t.act(t.id, { type: 'undo' });
				if (!first && !second) return t;
			}
		};
		const { db, donIn, stamp, play, state, act, id } = others();
		const seen = stamp();
		play(story);
		expect(() => playInFight(db, will, donIn, seen, story)).toThrow(Stale);
		expect(state('Don').bennies).toBe(2);
		// What others do does not get in the way.
		const now = stamp();
		act(id, { type: 'note', text: 'Rain.' });
		act(id, {
			type: 'change',
			id: act(id, { type: 'next' }).fight.combatants[1]!.id,
			patch: { wounds: 1 }
		});
		playInFight(db, will, donIn, now, story);
		expect(state('Don').bennies).toBe(1);
	});

	it('is refused for anyone else, alike whoever it is, and tells nothing of the GM', () => {
		const { db, id, idOf, play, stamp } = open();
		const said = ['Waylon', 'Sergeant', 'Regular 2'].map((n) =>
			message(() => play(story, will, idOf(id, n)))
		);
		said.push(message(() => play(story, will, 'nobody')));
		said.push(message(() => play(story, will, 'toString')));
		said.push(message(() => play(story, gm)));
		said.push(message(() => play(story, ann)));
		expect(new Set(said)).toEqual(new Set(['403 That is not a character of yours in this fight.']));
		expect(message(() => play({ type: 'pool', n: 9 }))).toMatch(/^400/);
		expect(status(() => actInFight(db, will, id, 0, { type: 'undo' }))).toBe(403);
		expect(status(() => fightSince(db, will, id, 0))).toBe(403);
		expect(stamp(gm)).toBeUndefined();
	});

	it('is over when the GM stops showing the fight, or ends it', () => {
		for (const ask of [{ type: 'share', on: false }, { type: 'end' }] as const) {
			const { db, id, donIn, stamp, act } = open();
			const seen = stamp();
			act(id, ask);
			expect(message(() => playInFight(db, will, donIn, seen, story))).toMatch(/^403/);
		}
	});

	it('lets the GM ask again when only players have moved the fight on', () => {
		const { db, id, play, act } = open();
		const had = getFight(db, gm, id);
		const ask = (what: FightRequest) =>
			actInFight(db, gm, id, had.revision, what, had.log.at(-1)!.seq);
		const again = () => {
			try {
				ask({ type: 'next' });
			} catch (err) {
				if (err instanceof MovedOn) return err.again;
				throw err;
			}
			return undefined;
		};
		expect(fightSince(db, gm, id, had.revision)).toBeUndefined();
		play(story);
		expect(fightSince(db, gm, id, had.revision)!.log).toHaveLength(had.log.length + 1);
		play(story);
		expect(again()).toBe(true);
		// Another of the GM's windows is another matter, whatever players did after.
		act(id, { type: 'note', text: 'Rain.' });
		play(story);
		expect(again()).toBe(false);
	});

	it('does not take a GM who undid a step for a player', () => {
		const { db, id, play, act } = open();
		const had = getFight(db, gm, id);
		act(id, { type: 'undo' });
		play(story);
		play(story);
		try {
			actInFight(db, gm, id, had.revision, { type: 'next' }, had.log.at(-1)!.seq);
			expect.unreachable();
		} catch (err) {
			expect(err).toMatchObject({ again: false });
		}
	});

	it('can be undone out of order while nothing since has touched that character', () => {
		const { db, don, id, idOf, play, state, act } = open();
		const before = savedState(db, don);
		play(story);
		const seq = getFight(db, gm, id).log.at(-1)!.seq;
		act(id, { type: 'change', id: idOf(id, 'Sergeant'), patch: { wounds: 1 } });
		act(id, { type: 'undo', seq });
		expect(state('Don').bennies).toBe(3);
		expect(state('Sergeant').wounds).toBe(1);
		expect(savedState(db, don)).toBe(before);

		play(story);
		const next = getFight(db, gm, id).log.at(-1)!.seq;
		act(id, { type: 'change', id: idOf(id, 'Don'), patch: { wounds: 1 } });
		expect(message(() => act(id, { type: 'undo', seq: next }))).toMatch(
			/^409 Something has happened/
		);
		// The GM's own steps are undone in order.
		const mine = getFight(db, gm, id).log.findLast(
			(l) => !l.by && l.text.includes('Sergeant')
		)!.seq;
		expect(message(() => act(id, { type: 'undo', seq: mine }))).toMatch(/^409/);
	});

	it('lets a player end their own turn, once, whatever the GM presses just after', () => {
		const { db, ambush, idOf, act } = table();
		const id = ambush();
		act(id, { type: 'share', on: true });
		act(id, { type: 'show', who: [{ ids: [idOf(id, 'Sergeant')], name: 'a big man' }] });
		const unitOf = (name: string) =>
			getFight(db, gm, id).fight.combatants.find((c) => c.name.includes(name))!.unit;
		const acting = () => getFight(db, gm, id).fight.turns;
		const cards = { Don: 'AS', Sergeant: 'KS', Waylon: 'QS', Regular: 'JS' };
		const typed = Object.fromEntries(Object.entries(cards).map(([n, card]) => [unitOf(n), card]));
		act(id, { type: 'deal', typed });
		const don = idOf(id, 'Don');
		const play = (ask: unknown) => playInFight(db, will, don, liveFight(db, will).stamps[don], ask);
		expect(acting()).toEqual([unitOf('Don')]);
		const had = getFight(db, gm, id);
		play({ do: 'end' });
		expect(acting()).toEqual([unitOf('Sergeant')]);
		expect(getFight(db, gm, id).log.at(-1)).toMatchObject({ by: 'will', type: 'next' });
		expect(message(() => play({ do: 'end' }))).toBe('400 It is not your turn.');
		// The GM pressed at the same moment: the page asks again for the same turn, and is refused.
		const next = { type: 'next', unit: unitOf('Don') } as const;
		const press = (at: typeof had) => actInFight(db, gm, id, at.revision, next, at.log.at(-1)!.seq);
		expect(() => press(had)).toThrow(MovedOn);
		expect(message(() => press(getFight(db, gm, id)))).toBe('400 Don Wulf is not acting now.');
		expect(acting()).toEqual([unitOf('Sergeant')]);
		act(id, { type: 'undo' });
		expect(acting()).toEqual([unitOf('Don')]);
	});

	it('tells of an attack without anything of the GM’s, and not at all when it is out of sight', () => {
		const { db, id, idOf, act } = open();
		const { fight } = getFight(db, gm, id);
		const by = idOf(id, 'Sergeant');
		const arm = fight.fighters[`${fight.combatants.find((c) => c.id === by)!.characterId}@1`]!.arms;
		const attack = (to: string) =>
			act(id, {
				type: 'attack',
				by: [by],
				arm: arm[0]!.key,
				at: [{ id: to }]
			});
		const { key } = liveFight(db, will);
		attack(idOf(id, 'Regular 2'));
		act(id, { type: 'close' });
		expect(liveFight(db, will).key).toBe(key);
		attack(idOf(id, 'Don'));
		const live = liveFight(db, will);
		expect(live.view!.deeds).toMatchObject([
			{ text: expect.stringMatching(/^Someone unseen (shot at|attacked) Don Wulf$/), atMine: true }
		]);
		expect(JSON.stringify(live)).not.toMatch(/SECRET/);
		expect(JSON.stringify(live.view!.deeds)).not.toContain(arm[0]!.name);
		expect(JSON.stringify(live)).not.toContain(by);
	});

	it('lets a player Soak their own Wounds, once a press, and be undone only in order', () => {
		const { db, id, donIn, idOf, stamp, play, state, act } = open();
		act(id, { type: 'change', id: donIn, patch: { shaken: false } });
		const by = idOf(id, 'Sergeant');
		const { fight } = getFight(db, gm, id);
		const { characterId } = fight.combatants.find((c) => c.id === by)!;
		const arm = fight.fighters[`${characterId}@1`]!.arms[0]!.key;
		// Again until it is no Critical Failure or miss: the dice are real here.
		for (;;) {
			const at = [{ id: donIn, tn: 1 }];
			act(id, { type: 'attack', by: [by], arm, at });
			const m = getFight(db, gm, id).fight.matter;
			if (m?.kind === 'attack' && m.shots[0]!.raises >= 0) break;
			act(id, { type: 'undo' });
		}
		act(id, { type: 'damage', shots: [0], typed: [30] });
		expect(liveFight(db, will).view!.mine[0]!.hits).toMatchObject([{ open: true }]);
		expect(liveFight(db, ann).view!.party[0]!.hits).toMatchObject([{ open: true }]);
		expect(liveFight(db, ann).view!.mine[0]!.hits).toEqual([]);
		const seen = stamp();
		play({ do: 'soak', hit: 0 });
		expect(() => playInFight(db, will, donIn, seen, { do: 'soak', hit: 0 })).toThrow(Stale);
		expect(state('Don').bennies).toBe(2);
		const { seq } = getFight(db, gm, id).log.at(-1)!;
		act(id, { type: 'note', text: 'Rain.' });
		expect(message(() => act(id, { type: 'undo', seq }))).toMatch(/^409/);
		act(id, { type: 'undo' });
		act(id, { type: 'undo' });
		expect(state('Don').bennies).toBe(3);
		// A hit that has since been taken is not there to be Soaked.
		const before = stamp();
		act(id, { type: 'take', shots: [0] });
		expect(message(() => playInFight(db, will, donIn, before, { do: 'soak', hit: 0 }))).toMatch(
			/^409/
		);
	});

	it('lets a player make the roll their Critical Failure calls for, and buy it again', () => {
		const { db, id, donIn, idOf, stamp, play, state, act } = open();
		act(id, { type: 'change', id: donIn, patch: { shaken: false } });
		const { fight } = getFight(db, gm, id);
		const { characterId } = fight.combatants.find((c) => c.id === donIn)!;
		const { arms } = Object.values(fight.fighters).find((_, i) =>
			Object.keys(fight.fighters)[i]!.startsWith(characterId)
		)!;
		const typed = [{ dice: [1], wild: 1 }];
		const at = [{ id: idOf(id, 'Sergeant') }];
		act(id, { type: 'attack', by: [donIn], arm: arms[0]!.key, at, typed });
		act(id, { type: 'mishap', by: donIn, typed: { table: 12 } });
		expect(liveFight(db, will).view!.mine[0]!.owed).toHaveLength(1);
		expect(liveFight(db, ann).view!.party[0]!.owed).toHaveLength(1);
		expect(liveFight(db, ann).view!.mine[0]!.owed).toEqual([]);
		const seen = stamp();
		play({ do: 'roll', owed: 0 });
		expect(() => playInFight(db, will, donIn, seen, { do: 'roll', owed: 0 })).toThrow(Stale);
		const { again } = liveFight(db, will).view!.mine[0]!.roll!;
		if (again) {
			// The answer may be the same roll as before, and even so it is not bought twice.
			const before = stamp();
			play({ do: 'reroll' });
			expect(() => playInFight(db, will, donIn, before, { do: 'reroll' })).toThrow(Stale);
			expect(state('Don').bennies).toBe(2);
		}
		play({ do: 'settle' });
		const { prone, vulnerable } = state('Don');
		expect(prone).toBe(!vulnerable);
		const now = () => liveFight(db, will).view!.mine[0]!;
		expect(now()).toMatchObject({ owed: [] });
		// Neither the roll nor the Benny comes out from under what was made of it, but in order they do.
		const { log } = getFight(db, gm, id);
		for (const l of log.slice(again ? -3 : -2, -1))
			expect(message(() => act(id, { type: 'undo', seq: l.seq }))).toMatch(/^409/);
		act(id, { type: 'undo' });
		expect(state('Don')).toMatchObject({ prone: false, vulnerable: false });
		expect(now()).toMatchObject({ owed: [{ tn: 4 }], roll: { tries: again ? 2 : 1 } });
		if (again) act(id, { type: 'undo' });
		expect(state('Don').bennies).toBe(3);
		act(id, { type: 'undo' });
		expect(now().roll).toBeUndefined();
		expect(now().owed).toHaveLength(1);
	});

	it('counts a player’s actions, once a press, and lets the GM give one back', () => {
		const { db, id, donIn, stamp, play, act } = open();
		const { fight } = getFight(db, gm, id);
		const { unit } = fight.combatants.find((c) => c.id === donIn)!;
		if (fight.turns.at(-1) !== unit) act(id, { type: 'go', unit });
		act(id, { type: 'change', id: donIn, patch: { shaken: false } });
		const acts = () => liveFight(db, will).view!.mine[0]!.acts;
		play({ do: 'declare', n: 2 });
		const seen = stamp();
		play({ do: 'act', on: 'other' });
		expect(() => playInFight(db, will, donIn, seen, { do: 'act', on: 'other' })).toThrow(Stale);
		expect(acts()).toEqual({ of: 2, spent: 1, fixed: false });
		play({ do: 'act', on: 'draw' });
		expect(message(() => play({ do: 'act', on: 'other' }))).toMatch(/^400 You have used all/);
		act(id, { type: 'actions', id: donIn, used: -1 });
		expect(acts()).toMatchObject({ spent: 1 });
		act(id, { type: 'undo' });
		act(id, { type: 'undo' });
		act(id, { type: 'undo' });
		expect(acts()).toMatchObject({ of: 2, spent: 0 });
		// Whoever Don broke in on is still in a turn, and is counted too.
		const now = getFight(db, gm, id).fight;
		const idle = now.combatants.find((c) => !now.turns.includes(c.unit))!;
		expect(message(() => act(id, { type: 'actions', id: idle.id, used: 1 }))).toBe(
			`400 It is not ${idle.name}'s turn.`
		);
	});

	it('lets a player attack and roll the damage, once a press, and only whom they can see', () => {
		const { db, id, donIn, idOf, stamp, play, act } = open();
		const { fight } = getFight(db, gm, id);
		const { unit } = fight.combatants.find((c) => c.id === donIn)!;
		if (fight.turns.at(-1) !== unit) act(id, { type: 'go', unit });
		act(id, { type: 'change', id: donIn, patch: { shaken: false } });
		const now = () => liveFight(db, will).view!.mine[0]!;
		const foe = idOf(id, 'Sergeant');
		const arm = now().arms[0]!.key;
		const what = { do: 'attack', arm, at: [{ id: foe }] };
		expect(message(() => play(what))).toBe('400 There is nobody like that to attack.');
		act(id, { type: 'show', who: [{ ids: [foe], name: 'a big man' }] });
		play({ do: 'declare', n: 3 });
		// Again until it hits: the dice are real here.
		let seen = stamp();
		for (;;) {
			seen = stamp();
			play(what);
			expect(() => playInFight(db, will, donIn, seen, what)).toThrow(Stale);
			if (now().attack!.roll) break;
			act(id, { type: 'undo' });
		}
		expect(getFight(db, gm, id).log.at(-1)).toMatchObject({ by: 'will', type: 'act' });
		expect(now().acts).toMatchObject({ of: 3, spent: 1, fixed: true });
		expect(JSON.stringify(liveFight(db, will))).not.toMatch(/SECRET/);
		expect(liveFight(db, ann).view!.party[0]!.attack).toEqual(now().attack);
		expect(status(() => playInFight(db, ann, donIn, stamp(), { do: 'damage' }))).toBe(403);
		seen = stamp();
		play({ do: 'damage' });
		expect(() => playInFight(db, will, donIn, seen, { do: 'damage' })).toThrow(Stale);
		expect(now().attack!.shots[0]!.damage).toBeGreaterThan(0);
		act(id, { type: 'take', shots: [0] });
		expect(now().attack).toBeUndefined();
	});

	it('lets a player recover, Test, Defend, hold and act, once a press each', () => {
		const { db, id, donIn, idOf, stamp, play, act, state } = open();
		const turn = () => {
			const { fight } = getFight(db, gm, id);
			const { unit } = fight.combatants.find((c) => c.id === donIn)!;
			if (fight.turns.at(-1) !== unit) act(id, { type: 'go', unit });
		};
		turn();
		const now = () => liveFight(db, will).view!.mine[0]!;
		const once = (what: object) => {
			const seen = stamp();
			play(what);
			expect(() => playInFight(db, will, donIn, seen, what)).toThrow(Stale);
			expect(JSON.stringify(liveFight(db, will))).not.toMatch(/SECRET/);
		};
		// The dice are real, so it may still be Shaken, or have failed critically.
		once({ do: 'try', as: 'unshake' });
		expect(now().tries).toEqual([]);
		if (now().roll!.settle) once({ do: 'settle' });
		act(id, { type: 'close' });
		if (state('Don').shaken) act(id, { type: 'change', id: donIn, patch: { shaken: false } });

		once({ do: 'hold' });
		expect(now()).toMatchObject({ hold: true });
		once({ do: 'go' });
		expect(now()).toMatchObject({ hold: false, turn: 'now' });

		once({ do: 'posture', how: 'defend' });
		expect(now()).toMatchObject({ posture: ['defend'], acts: { of: 1, spent: 1 } });
		act(id, { type: 'undo' });
		expect(now()).toMatchObject({ posture: [], acts: { spent: 0 } });

		const foe = idOf(id, 'Sergeant');
		const test = { do: 'test', to: foe, trait: 'taunt', effect: 'distracted' };
		expect(message(() => play(test))).toBe('400 There is nobody like that here.');
		act(id, { type: 'show', who: [{ ids: [foe], name: 'a big man' }] });
		once(test);
		expect(now().roll!.text).toBe('to Test a big man');
		expect(now().acts!.spent).toBe(1);
		expect(getFight(db, gm, id).log.at(-1)).toMatchObject({ by: 'will', type: 'act' });
		expect(state('Don').shaken).toBe(false);
		expect(liveFight(db, ann).view!.party[0]!.roll).toEqual(now().roll);
	});

	it('refuses in words for players when the GM has renamed them', () => {
		const { id, donIn, play, act } = open();
		act(id, { type: 'rename', id: donIn, name: 'SECRET traitor' });
		const asks = [
			{ do: 'benny', on: 'power' },
			{ do: 'reload', gun: 'none' },
			{ do: 'swap', gun: 'none', mag: 3 }
		];
		for (const a of asks) {
			const said = message(() => play(a));
			expect(said).toMatch(/^400/);
			expect(said).not.toMatch(/SECRET/);
		}
		expect(JSON.stringify(play(story))).not.toMatch(/SECRET/);
	});
});
