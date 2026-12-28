/** A vehicle design as it prints: one row of figures, notes, weapons and the slot table. */
import type { ItemOf, Rules } from '../rules.ts';
import { gatherMods, type SlotLine, type VehicleEvaluation } from './evaluate.ts';
import { speedPenalty } from './tables.ts';
import type { VehicleDoc, VehicleWeaponEntry } from './vehicle.ts';

export interface VehicleWeaponLine {
	name: string;
	range: string;
	damage: string;
	ap: string;
	rof: string;
	ammunition: string;
	notes: string[];
	/** True for one that a load brings: it is aboard only when that load is. */
	load: boolean;
}

export interface VehicleProfile {
	name: string;
	/** The row, in the order it prints. */
	row: { label: string; value: string }[];
	notes: string[];
	weapons: VehicleWeaponLine[];
	/** Against attackers of human size. */
	attacks: string;
	/** What its maker alone has parts for, and Repair rolls at -2 (SFC p. 64). */
	advanced: string[];
	maker?: string;
	/** The loads aboard, by name. */
	loads: string[];
	slots: { lines: SlotLine[]; full: number; used: number; total: number };
}

/** Mods that show in the figures, and need no note. */
const IN_THE_ROW = new Set([
	'armor',
	'toughness',
	'battered',
	'fragile',
	'handling',
	'reduced-handling',
	'increased-speed',
	'reduced-speed',
	'crew-seating',
	'reduced-crew',
	'passenger-pod'
]);

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const thousands = (n: number) => n.toLocaleString('en-US');

export const vehicleToughness = (d: { toughness: number; armor: number }): string =>
	d.armor ? `${d.toughness} (${d.armor})` : String(d.toughness);

function notesOf(doc: VehicleDoc, ev: VehicleEvaluation, rules: Rules): string[] {
	const d = ev.derived;
	const notes = d.speeds.map((s, i) => {
		const keeps = s.minMph ? `, must keep ${s.minMph} mph` : '';
		return i ? `${s.name} (${s.mph} mph${keeps})` : `${s.name}${keeps}`;
	});
	const count = new Map<string, number>();
	const names = new Map<string, string>();
	for (const m of gatherMods(doc, rules)) {
		const item = rules.get('vehicle-mod', m.id);
		if (!item || IN_THE_ROW.has(m.id)) continue;
		const name = m.text ? `${item.name} (${m.text})` : item.name;
		count.set(name, (count.get(name) ?? 0) + m.count);
		names.set(name, m.id);
	}
	const mods = [...count].map(([name, n]) => {
		if (names.get(name) === 'artificial-intelligence')
			return `${name} (${n > 1 ? 'd10' : 'd6'}${n > 2 ? ', ignores 2 points of Multi-Action' : ''})`;
		return n > 1 ? `${name} (${n})` : name;
	});
	const has = (id: string) => doc.mods.some((m) => m.id === id);
	if (d.heavyArmor) mods.push('Heavy Armor');
	// Every vehicle has harnesses (SFC p. 163) and, in this campaign, a radio suited to it.
	if (!has('unsafe')) mods.push('Safety Harnesses');
	mods.push(d.aircraft ? 'UHF radio' : 'VHF radio');
	mods.push(...doc.equipment.map((e) => e.name));
	return [...notes, ...mods.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))];
}

/** "2d8+1" with 2 more is "2d8+3". */
function addDamage(damage: string, more: number): string {
	if (!more) return damage;
	return damage.replace(/^(\d+d\d+)([+-]\d+)?/, (_, dice: string, plus?: string) => {
		const n = Number(plus ?? 0) + more;
		return n ? `${dice}${signed(n)}` : dice;
	});
}

const MOUNTS = { turret: 'Turret', pintle: 'Pintle Mount', remote: 'Remote Weapon Station' };

function weaponRows(
	w: ItemOf<'vehicle-weapon'>,
	e: Pick<VehicleWeaponEntry, 'linked' | 'reloads'> & Partial<VehicleWeaponEntry>,
	load: boolean
): VehicleWeaponLine[] {
	// Three linked weapons count as two (SFC p. 45).
	const link = e.linked >= 4 ? 2 : e.linked >= 2 ? 1 : 0;
	const mount = e.mount && (e.mount === 'fixed' ? 'Fixed' : MOUNTS[e.mount]);
	const shared = [
		...(mount ? [e.place ? `${mount}, ${e.place}` : mount] : []),
		...(link ? [`${e.linked} linked: +${link} to hit`] : []),
		...(w.minRof ? [`Minimum RoF ${w.minRof}`] : [])
	];
	const modes: NonNullable<typeof w.modes> = w.modes ?? [{ name: '', damage: w.damage ?? '' }];
	return modes.map((m, i) => {
		const ap = m.ap ?? w.ap;
		return {
			name: m.name ? `${w.name}, ${m.name.toLowerCase()}` : w.name,
			range: m.range ?? w.range ?? '',
			damage: addDamage(m.damage, 2 * link),
			ap: ap ? String(ap) : '—',
			rof: String(m.rof ?? w.rof ?? 'As fired'),
			ammunition: i ? 'Shared' : thousands(w.shots * (1 + e.reloads)),
			notes: [
				(m.heavyWeapon ?? w.heavyWeapon) ? 'HW' : 'Not HW',
				...((m.guided ?? w.guided) ? ['Guided'] : []),
				...(m.notes ? [m.notes] : []),
				...(i ? [] : [...(w.notes ? [w.notes] : []), ...shared])
			],
			load
		};
	});
}

export function vehicleProfile(
	doc: VehicleDoc,
	ev: VehicleEvaluation,
	rules: Rules
): VehicleProfile {
	const d = ev.derived;
	const weapons = doc.weapons.flatMap((e) => {
		const w = rules.get('vehicle-weapon', e.id);
		return w ? weaponRows(w, e, false) : [];
	});
	for (const id of new Set([...doc.loadOptions, ...doc.loads])) {
		const weapon = rules.get('vehicle-load', id)?.weapon;
		const w = weapon && rules.get('vehicle-weapon', weapon);
		if (w) weapons.push(...weaponRows(w, { linked: 1, reloads: 0 }, true));
	}

	const fast = speedPenalty(d.mph);
	const attacks = [
		d.scale ? `+${d.scale} to hit for Scale.` : 'No modifier for Scale.',
		...(fast ? [`At its Top Speed of ${thousands(d.mph)} mph, attackers take -${fast}.`] : [])
	].join(' ');

	return {
		name: doc.name,
		row: [
			{ label: 'Size', value: `${doc.size} (${d.frame})` },
			{ label: 'Handling', value: signed(d.handling) },
			{ label: 'Top Speed', value: `${thousands(d.mph)} mph (Speed Rating ${d.speedRating})` },
			{ label: 'Toughness', value: vehicleToughness(d) },
			{ label: 'Wounds', value: String(d.wounds) },
			{ label: 'Crew', value: `${doc.crew.operators}+${doc.crew.passengers}` },
			{
				label: 'Mods',
				value: `${ev.slots.total}${doc.loadSlots ? ` (${doc.loadSlots} for loads)` : ''}`
			},
			{ label: 'MV', value: doc.mv === undefined ? '—' : String(doc.mv) },
			{ label: 'Cost', value: 'Not for sale' }
		],
		notes: notesOf(doc, ev, rules),
		weapons,
		attacks,
		advanced: ev.lines.filter((l) => l.area).map((l) => l.name),
		...(doc.maker ? { maker: doc.maker } : {}),
		loads: doc.loads.map((id) => rules.name('vehicle-load', id)),
		slots: { lines: ev.lines, full: ev.slots.full, used: ev.slots.used, total: ev.slots.total }
	};
}

const table = (head: string[], rows: string[][]) =>
	[head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

/** What is said below the weapons, in either form. */
function closing(p: VehicleProfile): [label: string, text: string][] {
	const out: [string, string][] = [['Attacks against it', p.attacks]];
	if (p.loads.length) out.push(['Loaded with', `${p.loads.join(', ')}.`]);
	if (p.advanced.length)
		out.push([
			'Advanced',
			`${p.advanced.join(', ')}. Parts come only from ${p.maker ?? 'its maker'}, and Repair rolls on them are at -2. Mr. Fix It cancels the penalty.`
		]);
	return out;
}
const slotName = (l: SlotLine) => (l.area ? `${l.name} (reduced)` : l.name);
const weaponNotes = (w: VehicleWeaponLine) =>
	[...w.notes, ...(w.load ? ['When loaded'] : [])].join('. ');

/** The profile as plain text, for a message or a chat window. */
export function vehicleText(p: VehicleProfile): string {
	const weapons = p.weapons.map(
		(w) =>
			`${w.name}: Range ${w.range}, Damage ${w.damage}, AP ${w.ap}, RoF ${w.rof}, Ammunition ${w.ammunition}. ${weaponNotes(w)}.`
	);
	return [
		p.name,
		`${p.row.map((c) => `${c.label} ${c.value}`).join('; ')}.`,
		`Notes: ${p.notes.join(', ')}.`,
		...(weapons.length ? [weapons.join('\n')] : []),
		...closing(p).map(([label, text]) => `${label}: ${text}`),
		[
			...p.slots.lines.map(
				(l) =>
					`${slotName(l)}${l.count > 1 ? ` x${l.count}` : ''}: ${l.cost}${l.area ? ` of ${l.full}` : ''}`
			),
			`Total: ${p.slots.used} of ${p.slots.total} slots${p.slots.full === p.slots.used ? '' : `, ${p.slots.full} at full cost`}`
		].join('\n')
	].join('\n\n');
}

/** The profile in Markdown. */
export function vehicleMarkdown(p: VehicleProfile): string {
	const parts = [
		`### ${p.name}`,
		table(
			p.row.map((c) => c.label),
			[p.row.map((c) => c.value)]
		),
		`**Notes:** ${p.notes.join(', ')}.`
	];
	if (p.weapons.length)
		parts.push(
			table(
				['Weapon', 'Range', 'Damage', 'AP', 'RoF', 'Ammunition', 'Notes'],
				p.weapons.map((w) => [w.name, w.range, w.damage, w.ap, w.rof, w.ammunition, weaponNotes(w)])
			)
		);
	parts.push(...closing(p).map(([label, text]) => `**${label}:** ${text}`));
	parts.push(
		table(
			['Mod', 'Number', 'Slots each', 'Full cost', 'Cost here'],
			[
				...p.slots.lines.map((l) => [
					slotName(l),
					String(l.count),
					l.each === undefined ? '' : String(l.each),
					String(l.full),
					String(l.cost)
				]),
				['**Total**', '', '', String(p.slots.full), `${p.slots.used} of ${p.slots.total}`]
			]
		)
	);
	return parts.join('\n\n');
}
