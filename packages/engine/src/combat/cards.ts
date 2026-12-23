/**
 * Action Cards (SWADE pp. 91–92). The caller shuffles: every function here is given the deck in
 * the order it lies, so the same deck always deals the same round.
 */
import type { PlayProfile } from './state.ts';

export const SUITS = ['S', 'H', 'D', 'C'] as const;
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const;
export const JOKERS = ['RJ', 'BJ'] as const;

/** "AS", "10H", "RJ" for the red Joker. */
export type Card = string;
export const DECK: readonly Card[] = [
	...SUITS.flatMap((s) => [...RANKS].reverse().map((r) => `${r}${s}`)),
	...JOKERS
];

export const isJoker = (c: Card) => c === 'RJ' || c === 'BJ';

/** 2 to 14, and more for a Joker. */
export const rankOf = (c: Card) => (isJoker(c) ? 15 : RANKS.indexOf(c.slice(0, -1) as '2') + 2);

/** Higher acts sooner: Jokers, then by rank, and ties by suit from Spades to Clubs. */
export const cardValue = (c: Card) =>
	isJoker(c)
		? 100 - JOKERS.indexOf(c as 'RJ')
		: rankOf(c) * 4 + (3 - SUITS.indexOf(c.at(-1) as 'S'));

const SYMBOLS: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
export function cardText(c: Card): string {
	if (c === 'RJ') return 'Red Joker';
	if (c === 'BJ') return 'Black Joker';
	return `${c.slice(0, -1)}${SYMBOLS[c.at(-1)!]}`;
}

/** A card as typed: "as", "10 of hearts", "Q♦", "red joker". */
export function readCard(text: string): Card | undefined {
	const t = text.trim().toLowerCase();
	if (!t) return undefined;
	if (/^(?:r|red)?\s*(?:j(?:oker|kr))$/.test(t) || t === 'rj') return 'RJ';
	if (/^(?:b|black)\s*(?:j|joker)$/.test(t)) return 'BJ';
	const m =
		/^(10|[2-9]|[jqka]|ace|king|queen|jack|deuce|two|three|four|five|six|seven|eight|nine|ten)\s*(?:of\s*)?(s|h|d|c|♠|♥|♦|♣|spades?|hearts?|diamonds?|clubs?)$/.exec(
			t
		);
	if (!m) return undefined;
	const words: Record<string, string> = {
		ace: 'A',
		king: 'K',
		queen: 'Q',
		jack: 'J',
		deuce: '2',
		two: '2',
		three: '3',
		four: '4',
		five: '5',
		six: '6',
		seven: '7',
		eight: '8',
		nine: '9',
		ten: '10'
	};
	const suits: Record<string, string> = { '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C' };
	return `${words[m[1]!] ?? m[1]!.toUpperCase()}${suits[m[2]!] ?? m[2]![0]!.toUpperCase()}`;
}

/** The cards still to come, given the shuffled deck, what has been dealt and what lies in play. */
export class Draw {
	private left: Card[];
	private readonly deck: readonly Card[];
	used: Card[];
	private readonly inPlay: Set<Card>;

	constructor(deck: readonly Card[], used: readonly Card[], inPlay: readonly Card[] = []) {
		if (new Set(deck).size !== DECK.length || deck.some((c) => !DECK.includes(c)))
			throw new Error('That is not a full deck.');
		this.deck = deck;
		this.used = [...used];
		this.inPlay = new Set(inPlay);
		this.left = deck.filter((c) => !used.includes(c));
	}

	next(): Card {
		if (!this.left.length) {
			// The deck has run out: shuffle back what no one has in front of them.
			this.used = [...this.inPlay];
			this.left = this.deck.filter((c) => !this.inPlay.has(c));
			if (!this.left.length) throw new Error('There are more turns to deal than cards.');
		}
		return this.take(this.left[0]!);
	}

	/** A card dealt by hand, from the deck or from a real one. */
	take(c: Card): Card {
		this.left = this.left.filter((x) => x !== c);
		if (!this.used.includes(c)) this.used.push(c);
		this.inPlay.add(c);
		return c;
	}
}

export type CardTraits = Pick<PlayProfile, 'extraCards' | 'quick' | 'hesitant'>;

/** One turn's card, with the Edges and the Hindrance that bear on it, and all that was drawn. */
export function drawCard(draw: Draw, t: CardTraits): { card: Card; drawn: Card[] } {
	const drawn = [draw.next()];
	const best = () => drawn.reduce((a, b) => (cardValue(b) > cardValue(a) ? b : a));
	// Hesitant: two cards, and the lower; but a Joker is used (SWADE p. 25).
	if (t.hesitant) {
		drawn.push(draw.next());
		const joker = drawn.find(isJoker);
		const low = drawn.reduce((a, b) => (cardValue(b) < cardValue(a) ? b : a));
		return { card: joker ?? low, drawn };
	}
	for (let i = 0; i < t.extraCards; i++) drawn.push(draw.next());
	let card = best();
	// Quick: a Five or lower is replaced until it is not (SWADE p. 40).
	while (t.quick && rankOf(card) <= 5) {
		card = draw.next();
		drawn.push(card);
	}
	return { card, drawn };
}
