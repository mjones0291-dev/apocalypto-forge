/**
 * The tables of Section 15 as mechanics, with short words of our own. The events are Broken
 * Earth's (pp. 47–48) as the reference converts them; the rest is the reference's own.
 */
import type { Card } from '../combat/cards.ts';

export interface EventInfo {
	name: string;
	/** What it does, for the GM, before anything is rolled. */
	gist: string;
}

/** By card. A two to a nine brings no event. */
export const EVENTS: Readonly<Record<Card, EventInfo>> = {
	RJ: { name: 'Special event', gist: 'Something the GM has kept ready (Section 18).' },
	BJ: { name: 'Wandering Wild Card', gist: 'A named stranger comes by (Section 18).' },
	AC: {
		name: 'Monsters',
		gist: 'The PCs hunt them, or Force: fail −2d4 people and they stay; success −1d4.'
	},
	KC: {
		name: 'Epidemic',
		gist: 'Economy: fail −2d6 people and it goes on; success −1d6; raise, no deaths.'
	},
	QC: { name: 'Natural disaster', gist: 'One building is no use until it is mended.' },
	JC: { name: 'Food shortage', gist: '−1d6 × 5 food-days.' },
	'10C': { name: 'Bad weather', gist: 'Travel is a step harder this month.' },
	AD: { name: 'Economic boom', gist: '+5 food-days for each point of an Economy roll.' },
	KD: { name: 'Project breakthrough', gist: 'Building goes twice as fast until the next event.' },
	QD: {
		name: 'Great find',
		gist: 'Somebody offers the PCs a find: a card on the Scrounging tables.'
	},
	JD: { name: 'Extra resources', gist: '+5 food-days for each point of an Economy roll.' },
	'10D': { name: 'Good weather', gist: '+5 food-days for each herd, greenhouse and field.' },
	AH: { name: 'New immigrants', gist: 'As many people as a Morale roll comes to.' },
	KH: { name: 'Festival', gist: '+2 to Morale rolls until the next event.' },
	QH: { name: 'Food surplus', gist: '+1d6 × 5 food-days.' },
	JH: { name: 'Diplomatic overtures', gist: 'A neighbor proposes something; the PCs negotiate.' },
	'10H': { name: 'Artistic success', gist: '+1 to Morale rolls until next month’s card.' },
	AS: {
		name: 'Raiders',
		gist: 'The PCs hunt them, or Force: fail −1d8 people, −1d6 × 5 food-days, and they stay; success −1d6 and −1d4 × 5.'
	},
	KS: {
		name: 'Criminals',
		gist: 'The PCs look into it, or Force: fail −2d6 × 5 food-days, −1d4 people; success −1d4 × 5.'
	},
	QS: { name: 'Vandalism', gist: 'A work in progress is set back 1d4 weeks.' },
	JS: { name: 'Feud', gist: '−1 to Morale rolls until the next event.' },
	'10S': {
		name: 'Squatters',
		gist: '−1 to Economy until dealt with: by the PCs, or Force; a raise brings in 2d6 people.'
	}
};

export interface Breakdown {
	name: string;
	/** What it means while it is broken. */
	effect: string;
	/** What the GM is asked to name. */
	which?: string;
	/** Food-days lost at once. */
	food?: number;
}
/** What breaks when parts run short, by d12. */
export const BREAKDOWNS: Readonly<Record<number, Breakdown>> = {
	1: {
		name: 'The main power switchboard',
		effect: 'The town has only the backup generator: the fence lights or the icehouse, not both.'
	},
	2: {
		name: 'The radio tower',
		effect: 'No contact beyond the range of police and vehicle radios.'
	},
	3: {
		name: 'The canola mill or the biodiesel processor',
		effect: 'No fuel is made. If the next trade roll fails, fuel goes short too.',
		which: 'Which of the two'
	},
	4: {
		name: 'The clinic’s refrigerators',
		effect:
			'Stored blood and cold medicines are lost, and the clinic is not stocked for an epidemic.'
	},
	5: { name: 'The water pumps', effect: 'Water is carried by hand: −1 to Morale rolls.' },
	6: {
		name: 'The machine shop’s lathe',
		effect: 'No parts are made, and Repair on vehicles and heavy weapons is at −2.'
	},
	7: {
		name: 'The lights and cameras on one side of the fence',
		effect: 'After dark, −2 to notice anything there.',
		which: 'Which side'
	},
	8: { name: 'One of the two Army trucks', effect: 'The trade goods wait.', food: 5 },
	9: {
		name: 'A pickup or an SUV',
		effect: 'It is the one the characters were about to take.',
		which: 'Which one'
	},
	10: {
		name: 'The pre-Fall Stryker or the JLTV',
		effect: 'It cannot leave the barn.',
		which: 'Which of the two'
	},
	11: { name: 'A farm tractor', effect: 'Hay and snow are moved by hand.', food: 5 },
	12: { name: 'A .50-caliber machine gun', effect: 'It is off its mount.', which: 'Which one' }
};
export const [SWITCHBOARD, MILL, REFRIGERATORS, PUMPS] = [1, 3, 4, 5];

/** One large unit of trade, in food-days: enough to end a shortage. */
export const UNIT = 20;
/** What can be brought home, and the food-days in one of each. */
export const GOODS = {
	food: { label: 'Tons of food', each: 2 },
	cattle: { label: 'Head of cattle', each: 0.4 },
	silver: { label: 'Dollars in silver or trade goods', each: 1 / 60 },
	diesel: { label: 'Gallons of diesel', each: 1 / 30, ends: 'fuel' },
	parts: { label: 'Pickup loads of spare parts', each: UNIT, ends: 'parts' }
} as const;
export type Goods = keyof typeof GOODS;
