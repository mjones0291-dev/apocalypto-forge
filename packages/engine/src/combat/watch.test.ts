import { describe, expect, it } from 'vitest';
import { DECK, type Card } from './cards.ts';
import { plan, type Ask, type Joiner, type Step } from './fight.ts';
import { freshState, type PlayProfile, type StatePatch } from './state.ts';
import { FightError } from './table.ts';
import { playerView, replayWatched } from './watch.ts';

const person = (name: string, more: Partial<PlayProfile> = {}): PlayProfile => ({
	name,
	kind: 'pc',
	wildCard: true,
	pace: '6',
	parry: '5',
	toughness: '7 (2)',
	maxWounds: 3,
	bennies: 3,
	powerPoints: 0,
	extraCards: 0,
	quick: false,
	hesitant: false,
	tactician: 0,
	nerves: 0,
	gear: { guns: [], wear: [], spare: {} },
	...more
});
const joiner = (profile: PlayProfile, more: Partial<Joiner> = {}): Joiner => ({
	characterId: profile.name,
	version: 1,
	profile,
	side: profile.kind === 'pc' ? 'heroes' : 'foes',
	count: 1,
	keep: profile.kind === 'pc',
	...more
});
const ada = joiner(person('Ada'));
const cody = joiner(person('Cody'));
const thrall = person('Vampire Thrall', { kind: 'npc', wildCard: false, maxWounds: 0 });
const lord = joiner(person('Vampire Lord', { kind: 'npc', parry: '9', toughness: '12' }));

class Table {
	steps: Step[] = [];
	private n = 0;
	do(ask: Ask, ...top: Card[]) {
		this.steps.push(
			plan(this.fight, ask, {
				deck: () => [...top, ...DECK.filter((c) => !top.includes(c))],
				id: () => `id${++this.n}`,
				die: () => 1
			})
		);
		return this;
	}
	get fight() {
		return replayWatched(this.steps).fight;
	}
	id = (name: string) => this.fight.combatants.find((c) => c.name === name)!.id;
	ids = (...names: string[]) => names.map(this.id);
	view = (...own: string[]) => playerView(replayWatched(this.steps), new Set(own));
	seen = () => this.view().turns.flatMap((t) => t.who);
	names = () => this.seen().map((c) => c.name);
	now = () => this.view().turns.find((t) => t.now)?.who[0]!.name;
	change = (name: string, patch: StatePatch) =>
		this.do({ type: 'change', id: this.id(name), patch });
}
const table = (...who: Joiner[]) => new Table().do({ type: 'join', who });

describe('who players see', () => {
	it('is the player characters, and nobody else until the GM shows them', () => {
		const t = table(ada, lord, joiner(thrall, { count: 3 }));
		expect(t.names()).toEqual(['Ada']);
		expect(JSON.stringify(t.view('Ada'))).not.toMatch(/Vampire/);
		t.do({ type: 'show', who: [{ ids: t.ids('Vampire Lord'), name: 'the pale man' }] });
		expect(t.names()).toEqual(['Ada', 'the pale man']);
		t.do({ type: 'hide', ids: t.ids('Vampire Lord') });
		expect(t.names()).toEqual(['Ada']);
	});

	it('goes for a fight saved before players could watch', () => {
		const t = table(ada, lord);
		const old = JSON.parse(JSON.stringify(t.steps));
		for (const c of old[0].combatants) {
			delete c.shown;
			delete c.reveal;
		}
		const watched = replayWatched(old);
		expect(watched.fight.shared).toBe(false);
		expect(playerView(watched, new Set()).turns).toHaveLength(1);
	});

	it('never lists a player their own character as hidden, and keeps it from others', () => {
		const t = table(ada, cody);
		t.do({ type: 'hide', ids: t.ids('Cody') });
		expect(t.names()).toEqual(['Ada']);
		expect(t.view('Cody').turns).toHaveLength(2);
		expect(t.view('Cody').mine).toMatchObject([{ name: 'Cody', characterId: 'Cody' }]);
	});
});

describe('what players know them as', () => {
	it('is numbered as they are shown, whatever number the GM has', () => {
		const t = table(ada, joiner(thrall, { count: 5 }));
		const some = (...n: number[]) => t.ids(...n.map((i) => `Vampire Thrall ${i}`));
		t.do({ type: 'show', who: [{ ids: some(4), name: 'Drifter' }] });
		expect(t.names()).toEqual(['Ada', 'Drifter']);
		t.do({ type: 'show', who: [{ ids: some(1, 5), name: 'Drifter' }] });
		expect(t.names().sort()).toEqual(['Ada', 'Drifter', 'Drifter 2', 'Drifter 3']);
		// Hidden and shown again, it is the one they met.
		t.do({ type: 'hide', ids: some(4) });
		t.do({ type: 'show', who: [{ ids: some(4), name: 'Thrall' }] });
		expect(t.names()).toContain('Drifter');
		expect(t.names()).not.toContain('Thrall');
	});

	it('says nothing of the sheet when the GM gives no name', () => {
		const t = table(ada, lord, joiner(thrall, { count: 2, side: 'heroes' }));
		t.do({ type: 'show', who: [{ ids: t.fight.combatants.map((c) => c.id) }] });
		expect(t.names()).toEqual(['Ada', 'Foe', 'Ally 1', 'Ally 2']);
	});

	it("is not changed by the GM's own name for anyone", () => {
		const t = table(ada, lord);
		t.do({ type: 'show', who: [{ ids: t.ids('Vampire Lord'), name: 'the pale man' }] });
		t.do({ type: 'rename', id: t.id('Vampire Lord'), name: 'Dracula' });
		t.do({ type: 'rename', id: t.id('Ada'), name: 'Ada (bitten)' });
		expect(t.names()).toEqual(['Ada', 'the pale man']);
		t.do({ type: 'known', id: t.id('Dracula'), name: ' the Count ' });
		expect(t.names()).toEqual(['Ada', 'the Count']);
		expect(() => t.do({ type: 'known', id: t.id('Dracula'), name: ' ' })).toThrow(FightError);
		t.do({ type: 'known', id: t.id('Dracula'), name: 'Ada' });
		expect(t.names()).toEqual(['Ada', 'Ada 2']);
	});

	it('refuses to name or show what makes no sense', () => {
		const t = table(ada, lord);
		expect(() => t.do({ type: 'known', id: t.id('Vampire Lord'), name: 'x' })).toThrow(/first/);
		expect(() => t.do({ type: 'show', who: [{ ids: t.ids('Ada') }] })).toThrow(/already/);
		expect(() => t.do({ type: 'hide', ids: t.ids('Vampire Lord') })).toThrow(/not see/);
		expect(() => t.do({ type: 'share', on: false })).toThrow(/Nothing/);
	});
});

describe('what players see of them', () => {
	it('is a foe’s visible conditions alone, and more as the GM lets them', () => {
		const t = table(ada, lord);
		t.do({ type: 'show', who: [{ ids: t.ids('Vampire Lord'), name: 'the pale man' }] });
		t.change('Vampire Lord', {
			shaken: true,
			wounds: 2,
			conditions: [{ name: 'weak to sunlight' }],
			injuries: [{ name: 'Guts: battered' }]
		});
		const him = () => t.seen()[1]!;
		expect(him()).toEqual({
			id: t.id('Vampire Lord'),
			name: 'the pale man',
			side: 'foes',
			mine: false,
			down: false,
			signs: ['Shaken']
		});
		t.do({ type: 'reveal', ids: t.ids('Vampire Lord'), what: ['wounds', 'toughness'] });
		expect(him()).toMatchObject({ wounds: 2, fatigue: 0, toughness: '12' });
		expect(him()).not.toHaveProperty('parry');
		t.do({ type: 'reveal', ids: t.ids('Vampire Lord'), what: [] });
		expect(him()).not.toHaveProperty('wounds');
		// Down is down: that it may get up again is the GM's to know.
		t.change('Vampire Lord', { incapacitated: true, bleedingOut: true });
		expect(him()).toMatchObject({ down: true, signs: ['Shaken'] });
		const down = him();
		t.change('Vampire Lord', { dead: true });
		expect(him()).toEqual(down);
	});

	it('is everything for the whole party, and only their own are theirs', () => {
		const t = table(ada, cody);
		t.change('Cody', { wounds: 1, prone: true, bennies: 1, conditions: [{ name: 'cursed' }] });
		const [, his] = t.view('Ada').turns.flatMap((x) => x.who);
		expect(his).toMatchObject({ mine: false, wounds: 1, signs: ['Prone'] });
		expect(t.view('Ada').party).toEqual(t.view('Cody').mine);
		expect(t.view('Ada').party[0]!.state.conditions).toMatchObject([{ name: 'cursed' }]);
		// Somebody with nobody in it sees as much, and one the GM hides is hidden.
		expect(t.view().party.map((m) => m.name)).toEqual(['Ada', 'Cody']);
		t.do({ type: 'hide', ids: t.ids('Cody') });
		expect(t.view('Ada').party).toEqual([]);
		expect(JSON.stringify(t.view('Ada'))).not.toMatch(/cursed/);
		expect(t.view('Ada').mine.map((m) => m.state)).toEqual([freshState(ada.profile)]);
		expect(t.view('Cody').mine[0]!.state).toMatchObject({ bennies: 1, wounds: 1 });
	});
});

describe('the turn, as players see it', () => {
	const t = () => table(ada, lord, cody);
	const cards: Card[] = ['AS', 'KS', 'QS'];

	it('stays where it was while someone hidden acts', () => {
		const x = t().do({ type: 'deal' }, ...cards);
		expect(x.now()).toBe('Ada');
		const before = x.view();
		x.do({ type: 'next' });
		expect(x.view()).toEqual(before);
		x.do({ type: 'next' });
		expect(x.now()).toBe('Cody');
		expect(x.view().turns[0]).toMatchObject({ done: true, now: false });
		x.do({ type: 'next' });
		expect(x.view()).toMatchObject({ over: true });
		expect(x.now()).toBeUndefined();
	});

	it('looks the same with someone hidden in the fight as without', () => {
		const views = (who: Joiner[], top: Card[], turns: number) => {
			const x = table(...who).do({ type: 'deal' }, ...top);
			const out = [x.view()];
			for (let i = 0; i < turns; i++) {
				x.do({ type: 'next' });
				out.push(x.view());
			}
			// Combatants are numbered as they come here; in the app an id says nothing.
			const plain = out.map((v) =>
				JSON.stringify({ over: v.over, turns: v.turns.map((y) => [y.card, y.done, y.now]) })
			);
			return plain.filter((v, i) => v !== plain[i - 1]);
		};
		const without = views([ada, cody], ['AS', 'QS'], 2);
		expect(views([ada, lord, cody], ['AS', 'KS', 'QS'], 3)).toEqual(without);
		expect(views([ada, cody, lord], ['AS', 'QS', '2C'], 3)).toEqual(without);
		expect(views([lord, ada, cody], ['RJ', 'AS', 'QS'], 3)).toEqual(without);
	});

	it('is still theirs when someone hidden interrupts them, or they go on Hold before one', () => {
		const x = table(lord, ada, cody).do({ type: 'deal' }, 'AS', 'KS', 'QS');
		x.do({ type: 'hold', unit: x.fight.units[0]!.id });
		const before = x.view();
		expect(x.now()).toBe('Ada');
		x.do({ type: 'go', unit: x.fight.units[0]!.id });
		expect(x.view()).toEqual(before);
	});

	it('says nothing of someone hidden who acts on the card of one who is down', () => {
		/** Every view from when the drifter goes down on, with `count` of them and one shown. */
		const views = (count: number, when: 'before' | 'during') => {
			const x = table(joiner(thrall, { count }), ada, cody);
			const him = x.fight.combatants[0]!.id;
			const out: string[] = [];
			const look = () => {
				const v = x.view();
				const turns = v.turns.map((t) => [t.card, t.done, t.now, t.hold, t.who.map((c) => c.name)]);
				const now = JSON.stringify([v.round, v.over, turns]);
				if (now !== out.at(-1)) out.push(now);
			};
			x.do({ type: 'show', who: [{ ids: [him], name: 'Drifter' }] });
			x.do({ type: 'deal' }, 'AS', 'KS', 'QS');
			if (when === 'before') while (!x.view().over) x.do({ type: 'next' });
			x.do({ type: 'change', id: him, patch: { incapacitated: true } });
			look();
			for (let round = 0; round < 2; round++) {
				while (x.fight.turns.length) {
					x.do({ type: 'next' });
					look();
				}
				const unit = (name: string) => x.fight.combatants.find((c) => c.name === name)!.unit;
				const [first, second] = round ? ['10C', '9C'] : ['10H', '9H'];
				x.do({ type: 'deal', typed: { [unit('Ada')]: first!, [unit('Cody')]: second! } }, 'JS');
				look();
			}
			return out;
		};
		expect(views(2, 'before')).toEqual(views(1, 'before'));
		expect(views(2, 'during')).toEqual(views(1, 'during'));
	});

	it('is not marked for a card whose only one up is hidden', () => {
		const x = table(ada, joiner(thrall, { count: 2 }), cody);
		x.do({ type: 'show', who: [{ ids: x.ids('Vampire Thrall 1'), name: 'Drifter' }] });
		x.change('Vampire Thrall 1', { incapacitated: true });
		x.do({ type: 'deal' }, 'AS', 'KS', 'QS').do({ type: 'next' });
		expect(x.now()).toBe('Ada');
	});

	it("sends no card of anyone hidden, and a Tactician's cards to the party", () => {
		const x = table(joiner(person('Ada', { tactician: 1 })), lord, cody);
		x.do({ type: 'deal' }, 'AS', 'KS', 'QS', 'JS');
		expect(JSON.stringify(x.view('Cody'))).not.toMatch(/"KS"/);
		expect(x.view('Cody').party[0]!.spare).toEqual(['JS']);
		expect(x.view('Ada').mine[0]!.spare).toEqual(['JS']);
	});
});

describe('what is sent', () => {
	it('is only what is listed here', () => {
		const x = table(ada, lord).do({ type: 'deal' });
		x.do({ type: 'show', who: [{ ids: x.ids('Vampire Lord') }] });
		x.do({ type: 'reveal', ids: x.ids('Vampire Lord'), what: ['wounds', 'parry', 'toughness'] });
		const v = x.view('Ada');
		expect(Object.keys(v).sort()).toEqual([
			'deeds',
			'light',
			'mine',
			'over',
			'party',
			'round',
			'turns'
		]);
		expect(Object.keys(v.mine[0]!).sort()).toEqual(
			[
				'acts',
				'arms',
				'edges',
				'hold',
				'traits',
				'tries',
				'characterId',
				'hits',
				'loading',
				'owed',
				'id',
				'name',
				'posture',
				'profile',
				'spare',
				'state',
				'turn',
				'uses'
			].sort()
		);
		expect(Object.keys(v.turns[0]!).sort()).toEqual(
			['card', 'done', 'hold', 'id', 'interrupted', 'now', 'who'].sort()
		);
		const foe = v.turns.flatMap((t) => t.who).find((c) => !c.mine)!;
		expect(Object.keys(foe).sort()).toEqual(
			[
				'down',
				'fatigue',
				'id',
				'mine',
				'name',
				'parry',
				'side',
				'signs',
				'toughness',
				'wounds'
			].sort()
		);
	});
});
