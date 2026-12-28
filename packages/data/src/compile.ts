import {
	effectRefs,
	parseEffect,
	parseRequirement,
	requirementRefs,
	type Requirement
} from './dsl.ts';
import { ITEM_FIELDS, Item, LayerFile, type ItemKind, type Ruleset } from './schema.ts';

/** A layer file as loaded from disk: its path (for messages) and its parsed contents. */
export interface SourceFile {
	file: string;
	data: unknown;
}

export type CompiledItem = Item & { layer: string };

export interface BannedItem {
	id: string;
	name: string;
	kind: ItemKind;
	visibility: Item['visibility'];
	/** The layer the item came from and the layer that banned it. */
	from: string;
	by: string;
	reason: string;
}

export interface CompiledRuleset {
	id: string;
	name: string;
	version: string;
	layers: string[];
	settings: Ruleset['settings'];
	items: CompiledItem[];
	banned: BannedItem[];
}

export interface CompileResult {
	ruleset: CompiledRuleset;
	errors: string[];
	warnings: string[];
}

export interface CompileOptions {
	/** Check schemas and DSL syntax only, not that referenced ids exist (one layer alone). */
	schemaOnly?: boolean;
}

function issues(e: unknown): string {
	if (e && typeof e === 'object' && 'issues' in e && Array.isArray(e.issues)) {
		return e.issues
			.map(
				(i: { path: PropertyKey[]; message: string }) =>
					`${i.path.join('.') || '(item)'}: ${i.message}`
			)
			.join('; ');
	}
	return String(e);
}

function label(raw: unknown): string {
	if (raw && typeof raw === 'object' && 'id' in raw) return String(raw.id);
	return '(no id)';
}

/**
 * Apply a ruleset's layers in order. Within a layer, every file's items are added first and
 * then every file's ops run, in file order.
 */
export function compileRuleset(
	ruleset: Ruleset,
	layers: ReadonlyMap<string, SourceFile[]>,
	opts: CompileOptions = {}
): CompileResult {
	const errors: string[] = [];
	const warnings: string[] = [];
	const items = new Map<string, CompiledItem>();
	const banned = new Map<string, BannedItem>();

	/** Items are keyed by kind and id: ids are unique within a kind (skill psionics, AB psionics). */
	const key = (kind: string, id: string) => `${kind}:${id}`;
	const taken = (kind: string, id: string) => items.has(key(kind, id)) || banned.has(key(kind, id));

	/** Find the live item an op names. Without a kind, the id must name exactly one item. */
	const find = (id: string, kind: string | undefined, where: string, verb: string) => {
		const hits = [...items.entries()].filter(
			([, it]) => it.id === id && (!kind || it.kind === kind)
		);
		if (hits.length === 1) return hits[0]![0];
		if (hits.length === 0) errors.push(`${where}: ${verb} of unknown ${kind ?? 'id'} "${id}"`);
		else
			errors.push(
				`${where}: "${id}" names ${hits.map(([, it]) => it.kind).join(' and ')}; add kind`
			);
		return null;
	};

	const parseItem = (raw: unknown, where: string, layer: string): CompiledItem | null => {
		const r = Item.safeParse(raw);
		if (!r.success) {
			errors.push(`${where} ${label(raw)}: ${issues(r.error)}`);
			return null;
		}
		return { ...r.data, layer };
	};

	const addItem = (item: CompiledItem, where: string) => {
		if (taken(item.kind, item.id)) errors.push(`${where}: duplicate ${item.kind} id "${item.id}"`);
		else items.set(key(item.kind, item.id), item);
	};

	const ban = (k: string, by: string, reason: string) => {
		const it = items.get(k)!;
		items.delete(k);
		banned.set(k, {
			id: it.id,
			name: it.name,
			kind: it.kind,
			visibility: it.visibility,
			from: it.layer,
			by,
			reason
		});
	};

	for (const layer of ruleset.layers) {
		const files = layers.get(layer);
		if (!files) {
			errors.push(`ruleset ${ruleset.id}: layer "${layer}" not found`);
			continue;
		}
		const ops: { op: LayerFile['ops'][number]; where: string }[] = [];
		for (const { file, data } of files) {
			const parsed = LayerFile.safeParse(data);
			if (!parsed.success) {
				errors.push(`${file}: ${issues(parsed.error)}`);
				continue;
			}
			if (parsed.data.layer !== layer) {
				errors.push(`${file}: says layer "${parsed.data.layer}" but is in layer "${layer}"`);
				continue;
			}
			parsed.data.items.forEach((raw, i) => {
				const item = parseItem(raw, `${file} items[${i}]`, layer);
				if (item) addItem(item, file);
			});
			parsed.data.ops.forEach((op, i) => ops.push({ op, where: `${file} ops[${i}]` }));
		}

		for (const { op, where } of ops) {
			switch (op.op) {
				case 'add': {
					const item = parseItem(op.item, where, layer);
					if (item) addItem(item, where);
					break;
				}
				case 'replace': {
					const k = find(op.id, op.kind, where, 'replace');
					if (!k) break;
					const old = items.get(k)!;
					const item = parseItem(op.item, where, layer);
					if (!item) break;
					if (item.id !== old.id || item.kind !== old.kind)
						errors.push(`${where}: replacement is ${item.kind} "${item.id}", not ${k}`);
					else items.set(k, item);
					break;
				}
				case 'patch': {
					const k = find(op.id, op.kind, where, 'patch');
					if (!k) break;
					const old = items.get(k)!;
					const keys = [
						...Object.keys(op.set ?? {}),
						...Object.keys(op.append ?? {}),
						...Object.keys(op.remove ?? {})
					];
					const bad = keys.filter((f) => !ITEM_FIELDS.has(f) || f === 'id' || f === 'kind');
					if (bad.length) {
						errors.push(`${where}: patch of "${op.id}" sets unknown fields ${bad.join(', ')}`);
						break;
					}
					const { layer: _from, ...base } = old;
					const merged: Record<string, unknown> = { ...base, ...op.set };
					for (const [f, add] of Object.entries(op.append ?? {})) {
						const cur = merged[f] ?? [];
						if (!Array.isArray(cur)) {
							errors.push(`${where}: cannot append to "${f}" of "${op.id}": not a list`);
							continue;
						}
						const seen = new Set(cur.map((v) => JSON.stringify(v)));
						merged[f] = [...cur, ...add.filter((v) => !seen.has(JSON.stringify(v)))];
					}
					for (const [f, drop] of Object.entries(op.remove ?? {})) {
						const cur = merged[f];
						if (!Array.isArray(cur)) {
							errors.push(`${where}: cannot remove from "${f}" of "${op.id}": not a list`);
							continue;
						}
						const have = new Set(cur.map((v) => JSON.stringify(v)));
						const gone = new Set(drop.map((v) => JSON.stringify(v)));
						const missing = [...gone].filter((v) => !have.has(v));
						if (missing.length)
							errors.push(
								`${where}: patch of "${op.id}" removes ${missing.join(', ')} from "${f}", which is not there`
							);
						merged[f] = cur.filter((v) => !gone.has(JSON.stringify(v)));
					}
					const item = parseItem(merged, where, old.layer);
					if (item) items.set(k, item);
					break;
				}
				case 'ban': {
					const k = find(op.id, op.kind, where, 'ban');
					if (k) ban(k, layer, op.reason);
					break;
				}
				case 'restrict': {
					for (const id of op.allow) {
						const it = items.get(key(op.kind, id));
						if (!it || it.layer !== op.layer) {
							errors.push(
								`${where}: allows "${id}", which is not a ${op.kind} from layer ${op.layer}`
							);
						}
					}
					const allow = new Set(op.allow);
					for (const [k, it] of [...items.entries()]) {
						if (it.kind === op.kind && it.layer === op.layer && !allow.has(it.id))
							ban(k, layer, op.reason);
					}
					break;
				}
			}
		}
	}

	// DSL syntax for every item, and (unless schemaOnly) that every referenced id exists.
	const resolve = (ref: { kind: string; id: string }, where: string) => {
		if (opts.schemaOnly) return;
		if (items.has(key(ref.kind, ref.id))) return;
		if (banned.has(key(ref.kind, ref.id)))
			warnings.push(`${where}: refers to banned ${ref.kind} "${ref.id}"`);
		else errors.push(`${where}: unknown ${ref.kind} "${ref.id}"`);
	};
	const checkReqs = (list: string[], where: string) => {
		for (const src of list) {
			let r: Requirement;
			try {
				r = parseRequirement(src);
			} catch (e) {
				errors.push(`${where}: ${(e as Error).message}`);
				continue;
			}
			for (const ref of requirementRefs(r)) resolve(ref, where);
		}
	};
	const checkEffects = (list: string[], where: string) => {
		for (const src of list) {
			try {
				for (const ref of effectRefs(parseEffect(src))) resolve(ref, where);
			} catch (e) {
				errors.push(`${where}: ${(e as Error).message}`);
			}
		}
	};

	for (const it of items.values()) {
		const where = `[${it.layer}] ${it.kind} ${it.id}`;
		checkReqs(it.requirements, where);
		checkEffects(it.effects, where);
		if (it.kind === 'hindrance') {
			checkEffects(it.effectsMajor ?? [], where);
			for (const id of it.majorIncludes ?? []) resolve({ kind: 'hindrance', id }, where);
		}
		const takes = 'takes' in it ? it.takes : undefined;
		if (
			it.effects.some((e) => /:@ /.test(e)) &&
			!['attribute', 'skill', 'trait'].includes(takes ?? '')
		)
			errors.push(`${where}: a step:@ or bonus:@ effect needs takes: attribute, skill or trait`);
		if (it.kind === 'power')
			for (const m of it.modifiers) checkReqs(m.requirements, `${where} (${m.id})`);
		if (it.kind === 'edge') {
			if (it.improves) resolve({ kind: 'edge', id: it.improves }, where);
			if (it.grants) resolve({ kind: 'arcane-background', id: it.grants }, where);
		}
		if (it.kind === 'arcane-background') {
			resolve({ kind: 'skill', id: it.skill }, where);
			if (it.powerList !== 'any')
				for (const p of it.powerList) resolve({ kind: 'power', id: p }, where);
			for (const p of it.requiredPowers) resolve({ kind: 'power', id: p }, where);
		}
		if (it.kind === 'background') {
			for (const h of it.suggestedHindrances) resolve({ kind: 'hindrance', id: h }, where);
		}
		if (it.kind === 'vehicle-frame' && it.minSize > it.maxSize)
			errors.push(`${where}: minSize is over maxSize`);
		if (it.kind === 'vehicle-mod') {
			for (const id of it.locomotion ?? []) resolve({ kind: 'locomotion', id }, where);
			for (const id of [...(it.excludes ?? []), ...(it.needsOne ?? [])])
				resolve({ kind: 'vehicle-mod', id }, where);
		}
		if (it.kind === 'vehicle-weapon') {
			const own = it.slots !== undefined && it.minSize !== undefined;
			const none = it.slots === undefined && it.minSize === undefined;
			if (it.slotsOf ? !none : !own)
				errors.push(`${where}: give either slotsOf, or both slots and minSize`);
			if (!it.damage && !it.modes) errors.push(`${where}: needs damage or modes`);
			if (it.slotsOf) {
				resolve({ kind: 'vehicle-weapon', id: it.slotsOf }, where);
				const base = items.get(key('vehicle-weapon', it.slotsOf));
				if (base?.kind === 'vehicle-weapon' && base.slotsOf)
					errors.push(`${where}: slotsOf "${it.slotsOf}" has no slots of its own`);
			}
			for (const id of it.replacedBy ?? []) resolve({ kind: 'vehicle-weapon', id }, where);
		}
		if (it.kind === 'vehicle-load') {
			if (it.weapon) resolve({ kind: 'vehicle-weapon', id: it.weapon }, where);
			for (const id of it.cancels ?? []) resolve({ kind: 'vehicle-mod', id }, where);
		}
	}

	// Code-unit order, not localeCompare: the committed files must match a compile on any machine.
	const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
	const order = (a: { kind: string; name: string; id: string }, b: typeof a) =>
		cmp(a.kind, b.kind) || cmp(a.name, b.name) || cmp(a.id, b.id);

	return {
		ruleset: {
			id: ruleset.id,
			name: ruleset.name,
			version: ruleset.version,
			layers: ruleset.layers,
			settings: ruleset.settings,
			items: [...items.values()].sort(order),
			banned: [...banned.values()].sort(order)
		},
		errors,
		warnings
	};
}

/**
 * What one audience may see. Players get Part I material only: GM-visibility items and bans
 * of GM-visibility items are removed, so nothing GM-only reaches a player's browser.
 */
export function forAudience(r: CompiledRuleset, audience: 'player' | 'gm'): CompiledRuleset {
	if (audience === 'gm') return r;
	return {
		...r,
		items: r.items.filter((i) => i.visibility === 'player'),
		banned: r.banned.filter((b) => b.visibility === 'player')
	};
}
