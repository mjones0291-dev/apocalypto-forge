/** What can be put on a vehicle now, for the lists in the editor. */
import { evaluateVehicle, weaponMount, type Rules, type VehicleDoc } from '@sw-char/engine';
import type { Choice } from '../builder/OptionList.svelte';
import { cite } from '../format.ts';

const GROUPS: Record<string, string> = {
	core: 'Core',
	defensive: 'Defensive',
	offensive: 'Offensive',
	personnel: 'Personnel',
	power: 'Power',
	structural: 'Structural',
	negative: 'Negative qualities'
};
/** What taking another cannot mend by some other change of the design's Mods or crew. */
const BLOCKS = ['mod-max', 'mod-size', 'mod-locomotion', 'mod-excludes', 'armor-max'];

const slots = (n: number) => (n < 0 ? `gives ${-n} back` : `${n} slot${n === 1 ? '' : 's'}`);

/** Each Mod, with what it would cost, and why it cannot be taken if it cannot. */
export function modChoices(doc: VehicleDoc, rules: Rules): Choice[] {
	const now = evaluateVehicle(doc, rules);
	const known = new Set(now.issues.map((i) => i.message));
	return rules.all('vehicle-mod').map((m) => {
		const ev = evaluateVehicle({ ...doc, mods: [...doc.mods, { id: m.id, count: 1 }] }, rules);
		const reasons = ev.issues
			.filter(
				(i) => BLOCKS.includes(i.code) && (i.ref === `vehicle-mod:${m.id}` || !known.has(i.message))
			)
			.map((i) => i.message);
		return {
			key: m.id,
			name: m.name,
			status: reasons.length ? 'blocked' : m.access === 'gm' ? 'gm' : 'ok',
			reasons,
			meta: slots(ev.slots.used - now.slots.used),
			summary: m.summary,
			cite: cite(m.source),
			group: GROUPS[m.group] ?? m.group
		};
	});
}

/** Weapons to mount. One the campaign has its own profile for is not offered. */
export function weaponChoices(doc: VehicleDoc, rules: Rules): Choice[] {
	return rules
		.all('vehicle-weapon')
		.filter((w) => !w.replacedBy)
		.map((w) => {
			const mount = weaponMount(w, rules);
			const small = doc.size < mount.minSize ? `, for Size ${mount.minSize} or larger` : '';
			return {
				key: w.id,
				name: w.name,
				status: w.access === 'gm' ? 'gm' : 'ok',
				meta: slots(mount.slots) + small,
				summary: w.summary,
				cite: cite(w.source)
			};
		});
}
