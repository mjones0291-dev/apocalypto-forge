import {
	parseEffect,
	parseRequirement,
	type BannedItem,
	type CompiledItem,
	type CompiledRuleset,
	type Effect,
	type ItemKind,
	type Requirement
} from '@sw-char/data';

export type ItemOf<K extends ItemKind> = Extract<CompiledItem, { kind: K }>;

/** A compiled ruleset indexed for lookups, with parsed requirements and effects cached. */
export class Rules {
	private readonly items = new Map<string, CompiledItem>();
	private readonly bans = new Map<string, BannedItem>();
	private readonly requirements = new Map<string, Requirement>();
	private readonly effects = new Map<string, Effect>();

	constructor(readonly ruleset: CompiledRuleset) {
		for (const it of ruleset.items) this.items.set(`${it.kind}:${it.id}`, it);
		for (const b of ruleset.banned) this.bans.set(`${b.kind}:${b.id}`, b);
	}

	get<K extends ItemKind>(kind: K, id: string): ItemOf<K> | undefined {
		return this.items.get(`${kind}:${id}`) as ItemOf<K> | undefined;
	}

	all<K extends ItemKind>(kind: K): ItemOf<K>[] {
		return this.ruleset.items.filter((i): i is ItemOf<K> => i.kind === kind);
	}

	banned(kind: ItemKind, id: string): BannedItem | undefined {
		return this.bans.get(`${kind}:${id}`);
	}

	name(kind: ItemKind, id: string): string {
		return this.get(kind, id)?.name ?? this.banned(kind, id)?.name ?? id;
	}

	requirement(source: string): Requirement {
		let r = this.requirements.get(source);
		if (!r) this.requirements.set(source, (r = parseRequirement(source)));
		return r;
	}

	effect(source: string): Effect {
		let e = this.effects.get(source);
		if (!e) this.effects.set(source, (e = parseEffect(source)));
		return e;
	}

	setting<T extends boolean | number | string>(key: string, fallback: T): T {
		const v = this.ruleset.settings[key];
		return (typeof v === typeof fallback ? v : fallback) as T;
	}
}
