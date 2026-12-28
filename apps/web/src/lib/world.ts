/** What the pages and the server both need to know about places and organizations. */
export type EntryKind = 'place' | 'organization';

export const KIND_NAMES: Record<EntryKind, string> = {
	place: 'Place',
	organization: 'Organization'
};

/** Offered while typing; anything else may be written. */
export const TYPES: Record<EntryKind, readonly string[]> = {
	place: ['Region', 'Town', 'Freehold', 'Fort', 'Ruin', 'Building', 'Room', 'Landmark'],
	organization: ['Government', 'Militia', 'Army', 'Faction', 'Cult', 'Council', 'Traders', 'Band']
};

/** How one entry stands to another: read from the first, then from the second. */
export const LINKS = {
	'part-of': ['Part of', 'Includes'],
	'based-in': ['Based in', 'Home of'],
	controls: ['Controls', 'Controlled by'],
	ally: ['Ally of', 'Ally of'],
	enemy: ['Enemy of', 'Enemy of'],
	trade: ['Trades with', 'Trades with'],
	war: ['At war with', 'At war with']
} as const satisfies Record<string, readonly [string, string]>;
export type LinkKind = keyof typeof LINKS;

export const isLinkKind = (kind: string): kind is LinkKind => Object.hasOwn(LINKS, kind);
/** Read alike from both ends, so there is one between two entries whichever way it was made. */
export const isMutual = (kind: LinkKind) => LINKS[kind][0] === LINKS[kind][1];

export interface Branch<T> {
	entry: T;
	children: Branch<T>[];
}

/** Entries under those they lie in. One whose parent is not in the list stands at the top. */
export function treeOf<T extends { id: string; parentId?: string }>(entries: T[]): Branch<T>[] {
	const branches = new Map(
		entries.map((entry): [string, Branch<T>] => [entry.id, { entry, children: [] }])
	);
	const top: Branch<T>[] = [];
	for (const b of branches.values()) {
		const parent = b.entry.parentId ? branches.get(b.entry.parentId) : undefined;
		(parent?.children ?? top).push(b);
	}
	return top;
}
