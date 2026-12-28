import { isDeepStrictEqual } from 'node:util';
import type { VehicleDoc } from '@sw-char/engine';
import { PolicyError, type Status } from './policy.ts';

/** The GM's to give. A player's save keeps them as they are stored, whatever the browser sent. */
const GMS = ['schema', 'ruleset', 'advanced', 'approvals', 'overrides'] as const;

/** What a player may still change once the GM has approved the design. */
const PLAY = ['loads', 'appearance', 'notes', 'advancedAsked'] as const;

const same = (a: readonly string[], b: readonly string[]) =>
	isDeepStrictEqual([...new Set(a)].sort(), [...new Set(b)].sort());

/** Asking for the areas the design already has is no request. */
export function settleAsked(doc: VehicleDoc): VehicleDoc {
	if (!doc.advancedAsked || !same(doc.advancedAsked, doc.advanced)) return doc;
	const out = { ...doc };
	delete out.advancedAsked;
	return out;
}

export const sameAreas = (a: VehicleDoc, b: VehicleDoc) => same(a.advanced, b.advanced);

/** The stored design with those of the player's changes that a player may make. */
export function playerVehicleEdit(
	stored: VehicleDoc,
	next: VehicleDoc,
	status: Status
): VehicleDoc {
	const kept = Object.fromEntries(GMS.map((f) => [f, stored[f]])) as Pick<
		VehicleDoc,
		(typeof GMS)[number]
	>;
	const wanted: VehicleDoc = { ...next, ...kept };
	if (status !== 'approved') return settleAsked(wanted);

	const out: VehicleDoc = { ...stored };
	for (const f of PLAY) {
		delete (out as Partial<VehicleDoc>)[f];
		if (next[f] !== undefined) Object.assign(out, { [f]: next[f] });
	}
	if (!isDeepStrictEqual(out, wanted))
		throw new PolicyError(
			'This design is approved: you can change its loads, appearance and notes, and ask for advanced areas. For the rest, ask the GM to reopen it.'
		);
	return settleAsked(out);
}
