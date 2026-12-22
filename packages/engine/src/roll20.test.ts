import { readFileSync } from 'node:fs';
import { constants, deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { evaluate } from './evaluate.ts';
import {
	damageFields,
	roll20Character,
	roll20Command,
	sheetParry,
	sheetToughness,
	type Roll20Character
} from './roll20.ts';
import { MockRoll20 } from './roll20-mock.ts';
import { stated } from './statblock.ts';
import { testData, testVeterans } from './test-data.ts';

const { rules, profiles } = testData();
const veterans = testVeterans();
const docs = [
	...veterans.map((doc) => ({ id: doc.name, doc })),
	...profiles.map((p) => ({ id: p.id, doc: p.doc }))
];
const exported = (id: string): Roll20Character => {
	const { doc } = docs.find((d) => d.id.includes(id))!;
	return roll20Character(id, doc, evaluate(doc, rules), rules);
};

const fields = JSON.parse(
	readFileSync(new URL('../fixtures/roll20-fields.json', import.meta.url), 'utf8')
) as { plain: string[]; repeating: Record<string, string[]> };

describe('the Roll20 export', () => {
	it('writes only fields the sheet has, spelled as it spells them', () => {
		const plain = new Set(fields.plain);
		const unknown = new Set<string>();
		for (const { id, doc } of docs) {
			const c = roll20Character(id, doc, evaluate(doc, rules), rules);
			for (const f of Object.keys({ ...c.attributes, ...c.initial }))
				if (!plain.has(f) && !plain.has(f.replace(/_max$/, ''))) unknown.add(f);
			for (const r of c.rows)
				for (const f of Object.keys({ ...r.values, ...r.initial }))
					if (!fields.repeating[r.section]?.includes(f)) unknown.add(`${r.section}: ${f}`);
		}
		expect([...unknown]).toEqual([]);
	});

	it.each(docs)("comes to the engine's Parry and Toughness on the sheet: $id", ({ id, doc }) => {
		const ev = evaluate(doc, rules);
		const { d } = stated(doc, ev.derived, rules);
		const c = roll20Character(id, doc, ev, rules);
		const n = (f: string) => Number(c.attributes[f] ?? 0);
		const rows = (s: string) => c.rows.filter((r) => r.section === s).map((r) => r.values);

		const fighting =
			c.attributes.staticfighting === 'on'
				? { die: n('fighting') as 4, bonus: n('fightingmod') }
				: undefined;
		const shield = Math.max(0, ...rows('shields').map((s) => Number(s.ShieldParry)));
		expect(sheetParry(fighting) + n('parryMod') + shield).toBe(d.parryWithShield ?? d.parry);

		// The sheet's sum of worn armor: the best piece that covers the torso, plus each stacked one.
		const torso = rows('armor').filter((a) => !['1', '6', '7'].includes(a.AreaProtected!));
		const worn = (a: Record<string, string>) => Number(a.ArmorTypeProtection);
		const armor =
			Math.max(0, ...torso.filter((a) => a.armorstack === '0').map(worn)) +
			torso.reduce((sum, a) => sum + Math.floor(worn(a) * Number(a.armorstack)), 0);
		const vigor = { die: n('vigor') as 4, bonus: n('vigormod') };
		expect(armor).toBe(d.armor);
		expect(sheetToughness(vigor, n('size')) + n('tufnessMod') + armor).toBe(d.toughness);
	});

	it("writes the dice each roll uses, which the sheet's scripts do not do for a Mod", () => {
		const c = exported('Sven');
		expect(c.attributes).toMatchObject({
			agility_rank: '1d12!',
			shooting_rank: '1d12!+2[trait]',
			shooting_display: 'd12+2',
			stealth_rank: '1d12!'
		});
		const dice = (name: string) => {
			const { values } = exported('Don Wulf').rows.find((r) => r.key === name)!;
			return [values.weapondmg, values.weapondamage];
		};
		expect(dice('Republic battle rifle')).toEqual(['2d10!+2', '2d10+2']);
		expect(dice('Bayonet, in the hand')).toEqual(['@{strength_rank}+1d4!+0', 'Str+1d4+0']);
		for (const { id, doc } of docs) {
			const { attributes: a, rows } = roll20Character(id, doc, evaluate(doc, rules), rules);
			for (const f of Object.keys(a))
				if (f.startsWith('static') && a[f] === 'on' && f !== 'staticKnowledgeOther')
					expect(a[`${f.slice(6)}_rank`], `${id} ${f}`).toMatch(/^1d\d+!/);
			for (const r of rows)
				if (r.section === 'weapons') expect(r.values.weapondmg, `${id} ${r.key}`).toMatch(/\d$/);
				else if (r.section === 'spells') expect(r.values.spelldmg, `${id} ${r.key}`).toBe('2d6!+0');
		}
	});

	it('gives every row its own key', () => {
		for (const { id, doc } of docs) {
			const c = roll20Character(id, doc, evaluate(doc, rules), rules);
			const keys = c.rows.map((r) => `${r.section}:${r.key}`);
			expect(new Set(keys).size, id).toBe(keys.length);
		}
	});

	it('splits damage into the sheet’s fields', () => {
		const of = (d: string) => Object.values(damageFields(d)!.fields).join(' ');
		expect(of('Str+d8+2')).toBe('strength 1 d8! 2');
		expect(of('Str')).toBe('strength 0 d4! 0');
		expect(of('4d10+1 MBT')).toBe('na 4 d10! 1');
		expect(of('2d8−1')).toBe('na 2 d8! -1');
		expect(of('1–3d6')).toBe('na 3 d6! 0');
		expect(damageFields('4d10+1 MBT')!.note).toBe('MBT');
		expect(damageFields('by target')).toBeUndefined();
	});

	it('has a place for the damage of every weapon it lists', () => {
		for (const { id, doc } of docs)
			for (const r of roll20Character(id, doc, evaluate(doc, rules), rules).rows)
				if (r.section === 'weapons')
					expect(r.values.dmgnumdice !== '0' || r.values.damageatt === 'strength', r.key).toBe(
						true
					);
	});

	it('gives two weapons of one name a row each', () => {
		const { doc } = docs[0]!;
		const two = { ...doc, gear: ['Glock 17', 'silvered Glock 17'] };
		const c = roll20Character('x', two, evaluate(two, rules), rules);
		const weapons = c.rows.filter((r) => r.section === 'weapons').map((r) => r.key);
		expect(weapons).toHaveLength(2);
		expect(new Set(weapons).size).toBe(2);
	});

	it('keeps ties and notes out of the Bio, which players may be shown', () => {
		const { doc } = docs[0]!;
		const c = { ...doc, ties: 'TIES', notes: 'NOTES' };
		const out = roll20Character('x', c, evaluate(c, rules), rules);
		expect(out.bio).not.toMatch(/TIES|NOTES/);
		expect(out.gmnotes).toMatch(/TIES.*NOTES/);
	});

	it('writes only values the sheet’s menus offer', () => {
		const menus: Record<string, string> = {
			armorstack: '0 .5 1',
			AreaProtected: '1 2 3 4 5 6 7 8',
			armorminstrength: '0 4 6 8 10 12',
			weaponminstrength: '0 4 6 8 10 12',
			weaponbutton: '0 1 2',
			weaponskill:
				'athletics faith fighting focus performance psionics shooting spellcasting weirdscience spirit unskilled',
			spellskill:
				'athletics faith focus performance psionics spellcasting spirit weirdscience unskilled',
			spellbutton: '0 1 2',
			damageatt: 'na strength agility smarts spirit vigor',
			dmgdietype: 'd4! d6! d8! d10! d12! d20!',
			linkedknowledgeotheratt: 'sma-u agl-u spi-u str-u vig-u na-u',
			knowledgeother: '4 6 8 10 12',
			tookat: 'Racial Creation Advance GM',
			runningDie: '1d4 1d6 1d8 1d10 1d12'
		};
		for (const { id, doc } of docs) {
			const c = roll20Character(id, doc, evaluate(doc, rules), rules);
			for (const values of [c.attributes, ...c.rows.map((r) => r.values)])
				for (const [f, v] of Object.entries(values))
					if (menus[f]) expect(menus[f].split(' '), `${id} ${f}`).toContain(v);
		}
	});

	it('escapes what was typed by hand in the Bio', () => {
		const { doc } = docs[0]!;
		const odd = { ...doc, concept: '<script>x</script>\nline two', gear: ['a <b>"box"</b>'] };
		const c = roll20Character('x', odd, evaluate(odd, rules), rules);
		expect(c.bio).toContain('&lt;script&gt;x&lt;/script&gt;<br>line two');
		expect(c.bio).not.toMatch(/<(script|b)>/);
	});
});

const command = (chars: Roll20Character[]) => roll20Command(chars, deflateRawSync);

describe('the import script', () => {
	it('takes what the Forge copied straight from chat', () => {
		const r = new MockRoll20();
		const wulf = exported('Don Wulf');
		const text = command([wulf]);
		expect(text).toMatch(/^!apoc-import FORGE\(\d+\.[-\w]+\)FORGE$/);
		expect(text.length).toBeLessThan(6000);
		r.say(text);
		const [who] = r.find({ _type: 'character' });
		expect(who!.props).toMatchObject({ name: 'Don Wulf', bio: wulf.bio, gmnotes: wulf.gmnotes });
		expect(r.attributes(who!)).toMatchObject({ shooting_rank: '1d10!+1[trait]' });
		who!.set('bio', 'mine');
		r.say(text);
		expect(who!.props.bio).toBe('mine');
		r.say(`${text} --bio`);
		expect(who!.props.bio).toBe(wulf.bio);
		expect(r.find({ _type: 'character' })).toHaveLength(1);
	});

	it('reads every character back exactly, however it was compressed', () => {
		const chars = docs.map(({ id, doc }) => roll20Character(id, doc, evaluate(doc, rules), rules));
		const ways: ((b: Uint8Array) => Uint8Array)[] = [
			(b) => deflateRawSync(b),
			(b) => deflateRawSync(b, { level: 0 }),
			(b) => deflateRawSync(b, { level: 1 }),
			(b) => deflateRawSync(b, { strategy: constants.Z_FIXED }),
			(b) => deflateRawSync(b, { strategy: constants.Z_HUFFMAN_ONLY })
		];
		const r = new MockRoll20();
		for (const way of ways) expect(r.read(roll20Command(chars, way))).toEqual(chars);
		for (const c of chars) expect(r.read(command([c]))).toEqual([c]);
		expect(chars.length).toBeGreaterThan(50);
	});

	it('says how much arrived when chat cuts the text short', () => {
		const r = new MockRoll20();
		const text = command([exported('Don Wulf')]);
		r.say(text.slice(0, 2000));
		expect(r.chat.at(-1)).toMatch(/only 19\d\d of the \d{4} characters/);
		r.say(text.replace(/\)FORGE$/, 'A)FORGE'));
		expect(r.chat.at(-1)).toContain('damaged');
		r.say('!apoc-import FORGE(4.AAAA)FORGE');
		expect(r.chat.at(-1)).toContain('damaged');
		r.gm = false;
		const said = r.chat.length;
		r.say(text);
		expect(r.chat).toHaveLength(said);
		expect(r.objs).toHaveLength(0);
	});

	const setup = (...list: Roll20Character[]) => {
		const r = new MockRoll20();
		const handout = r.create('handout', { name: 'From the Forge', notes: '' });
		const run = (chars: Roll20Character[], flags = '') => {
			// Roll20's editor wraps the text in markup and may break it across lines.
			const text = command(chars).replace(/(.{500})/g, '$1<br>\n');
			handout.set('notes', `<p>Pasted:&nbsp;</p><p>${text}</p>`);
			r.say(`!apoc-import ${flags}From the forge`);
		};
		run(list);
		return { r, run, handout, who: () => r.find({ _type: 'character' }) };
	};

	it('makes a character with every field and row', () => {
		const wulf = exported('Don Wulf');
		const { r, who } = setup(wulf);
		expect(who()).toHaveLength(1);
		expect(who()[0]!.props).toMatchObject({ name: 'Don Wulf', bio: wulf.bio });
		const a = r.attributes(who()[0]!);
		expect(a).toMatchObject({ shooting: '10', staticshooting: 'on', wounds: '0', wounds_max: '3' });
		const values = Object.values(a);
		for (const row of wulf.rows)
			for (const v of Object.values(row.values)) if (v) expect(values).toContain(v);
		expect(r.chat.at(-1)).toContain('Created Don Wulf');
	});

	it('gives rows ids that Roll20 can tell from the field names', () => {
		const { r, who } = setup(...veterans.map((v) => exported(v.name)));
		const names = who().flatMap((c) => Object.keys(r.attributes(c)));
		const rows = names.filter((n) => n.startsWith('repeating_'));
		expect(rows.length).toBeGreaterThan(500);
		for (const n of rows)
			expect(n).toMatch(/^repeating_[a-z]+_-[-0-9A-Za-z]{19}_[A-Za-z]+(_max|_rank|_display)?$/);
	});

	it('keeps text beyond ASCII whole', () => {
		const c = { ...exported('Don Wulf'), name: 'Señor “Frío” −2 日本 🎲' };
		expect(setup(c).who()[0]!.props.name).toBe(c.name);
	});

	it('has every value in place before the sheet’s scripts first run', () => {
		const wulf = exported('Don Wulf');
		const r = new MockRoll20();
		let checked = false;
		r.onWorker = (attr) => {
			if (checked) return;
			checked = true;
			const a = r.attributes(r.objs.find((o) => o.id === attr.props.characterid)!);
			for (const [k, v] of Object.entries(wulf.attributes))
				if (v !== '' && k !== attr.props.name) expect(a[k], k).toBe(v);
		};
		r.create('handout', { name: 'x', notes: command([wulf]) });
		r.say('!apoc-import x');
		expect(checked).toBe(true);
	});

	it('updates the same character, and keeps what play and the GM changed', () => {
		const c = exported('Anathema');
		const { r, run, who } = setup(c);
		const ch = who()[0]!;
		const attr = (name: string) => r.find({ type: 'attribute', characterid: ch.id, name })[0]!;
		const count = () => r.find({ type: 'attribute', characterid: ch.id }).length;
		attr('wounds').set({ current: '2' });
		attr('PowerPoints').set({ current: '7' });
		const shots = r.objs.find((o) => /_shots$/.test(String(o.props.name)))!;
		shots.set({ current: '3' });
		ch.set('bio', 'My own words');
		r.create('attribute', {
			name: 'repeating_gear_-AAAAAAAAAAAAAAAAAAA_item',
			characterid: ch.id,
			current: 'a lucky coin'
		});
		const before = count();

		const changed = {
			...c,
			name: 'Anathema V.',
			attributes: { ...c.attributes, faith: '10', PowerPoints_max: '25' }
		};
		run([changed]);
		expect(who()).toHaveLength(1);
		expect(count()).toBe(before);
		expect(ch.props).toMatchObject({ name: 'Anathema V.', bio: 'My own words' });
		expect(attr('faith').props.current).toBe('10');
		expect(attr('wounds').props.current).toBe('2');
		expect(attr('PowerPoints').props).toMatchObject({ current: '7', max: '25' });
		expect(shots.props.current).toBe('3');
		expect(r.objs.some((o) => o.props.current === 'a lucky coin')).toBe(true);
		expect(r.chat.at(-1)).toContain('Updated Anathema V.');

		run([changed], '--bio ');
		expect(ch.props.bio).toBe(c.bio);
	});

	it('takes away its own rows that the Forge no longer has, armor off first', () => {
		const c = exported('Don Wulf');
		const { r, run, who } = setup(c);
		const off: string[] = [];
		r.onWorker = (a) => void off.push(`${String(a.props.name)}=${String(a.props.current)}`);
		run([{ ...c, rows: c.rows.filter((x) => x.section !== 'armor') }]);
		const names = Object.keys(r.attributes(who()[0]!));
		expect(names.some((n) => n.startsWith('repeating_armor_'))).toBe(false);
		expect(names.some((n) => n.startsWith('repeating_weapons_'))).toBe(true);
		expect(off.some((o) => /_armorWorn=0$/.test(o))).toBe(true);
	});

	it('brings in a whole group from one handout', () => {
		const { r, who } = setup(exported('raider-boss'), exported('raider'), exported('bear'));
		expect(who()).toHaveLength(3);
		expect(r.chat).toHaveLength(1);
	});

	it('leaves a character of the same name that it did not make alone', () => {
		const r = new MockRoll20();
		const mine = r.create('character', { name: 'Don Wulf', bio: 'the old one' });
		r.create('handout', { name: 'x', notes: command([exported('Don Wulf')]) });
		r.say('!apoc-import x');
		expect(r.find({ type: 'character' })).toHaveLength(2);
		expect(r.attributes(mine)).toEqual({});
		expect(mine.props.bio).toBe('the old one');
	});

	it('says what is wrong and changes nothing', () => {
		const { r, handout, who } = setup(exported('bear'));
		const objects = r.objs.length;
		const text = command([exported('raider')]);
		const say = (notes: string, command = '!apoc-import From the Forge') => {
			handout.set('notes', notes);
			r.say(command);
			return r.chat.at(-1);
		};
		expect(say('hello')).toContain('no text from the Forge');
		expect(say(text.slice(0, 900))).toMatch(/only \d+ of the/);
		expect(say(`${text.slice(0, 900)})FORGE`)).toContain('damaged');
		expect(say('FORGE[abc]FORGE')).toContain('older Forge');
		expect(say(text, '!apoc-import Nowhere')).toContain('No handout is called');
		expect(say(text, '!apoc-import')).toContain('Copy a character in the Forge');
		const said = r.chat.length;
		r.gm = false;
		say(text);
		expect(r.chat).toHaveLength(said);
		expect(r.objs).toHaveLength(objects);
		expect(who()).toHaveLength(1);
	});
});
