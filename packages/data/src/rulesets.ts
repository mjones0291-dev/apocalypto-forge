import { Ruleset } from './schema.ts';

/**
 * The default ruleset: Apocalypto 2026 Rules Reference v2.0 (draft, December 2026).
 * Settings are those of §4 "Setting rules in force" and §5 "Creation sequence".
 */
export const apocalypto2046v2 = Ruleset.parse({
	id: 'apocalypto-2046-v2',
	name: 'Apocalypto 2026 (v2.0)',
	version: '2.0-draft',
	layers: ['swade', 'dlww', 'dlwc', 'hc', 'fc', 'sfc', 'apoc-2046-v2.0'],
	settings: {
		moreSkillPoints: true,
		grittyDamage: true,
		woundCap: true,
		conviction: true,
		skillSpecialization: true,
		difficultHealing: true,
		fanatics: true,
		attributePoints: 5,
		skillPoints: 15,
		maxHindrancePoints: 4,
		startingSilver: 250,
		startingWear: 2,
		humanFreeEdge: true,
		maxArcaneBackgrounds: 1,
		commonKnowledgeIsSmarts: true,
		/** Section 8: crewed aircraft are held to the Vehicle Guide's Toughness, without Heavy Armor. */
		aircraftLimit: true,
		/** Section 4: core skills are SWADE's, with one of these in place of Common Knowledge. */
		coreSkillChoice: 'craft|driving|riding'
	}
});

/** Every ruleset the build compiles. */
export const RULESETS: Ruleset[] = [apocalypto2046v2];
