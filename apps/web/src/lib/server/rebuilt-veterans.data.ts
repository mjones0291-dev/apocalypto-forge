/** For migration 10: the veterans as offered until 22 December 2026, and as rebuilt that day. */
export interface VeteranBuild {
	build: { mode: string; note?: string; [key: string]: unknown };
	augmentations: unknown[];
	worn: unknown;
	gear: string[];
	approvals: unknown[];
}

export const REBUILT: Record<string, { was: VeteranBuild; now: VeteranBuild }> = {
	'anathema-vice': {
		was: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 8, smarts: 6, spirit: 8, strength: 4, vigor: 4 },
					coreSkill: 'driving',
					skills: [
						{ id: 'faith', die: 8, specializations: [] },
						{ id: 'fighting', die: 8, specializations: ['Short Blade'] },
						{ id: 'language', die: 4, specializations: [], text: 'the player names it' },
						{ id: 'notice', die: 6, specializations: [] },
						{ id: 'occult', die: 6, specializations: [] },
						{ id: 'persuasion', die: 8, specializations: [] },
						{ id: 'shooting', die: 6, specializations: ['Long Gun, Self-loading'] },
						{ id: 'stealth', die: 6, specializations: [] },
						{ id: 'thievery', die: 6, specializations: [] }
					],
					hindrances: [
						{ id: 'heroic' },
						{ id: 'talisman', major: false, text: 'her gris-gris bag' },
						{ id: 'wanted', major: false }
					],
					hindrancePoints: { attributes: 0, edges: 1, skills: 2 },
					edges: [
						{
							id: 'arcane-background',
							choice: 'voodooist',
							powers: ['fury-of-the-petro-loa', 'havoc']
						},
						{ id: 'power-points' }
					]
				},
				advances: [
					{ attribute: 'spirit' },
					{ skills: ['faith', 'healing'] },
					{ edge: 'been-to-the-crossroads' },
					{ attribute: 'spirit' },
					{ skills: ['faith', 'performance'] },
					{ powers: ['detect-conceal-arcana', 'scrying'], edge: 'new-powers' },
					{ edge: 'dodge' },
					{ attribute: 'vigor' },
					{ powers: ['puppet', 'zombie'], edge: 'new-powers' },
					{ edge: 'holy-unholy-warrior' },
					{ edge: 'attractive' },
					{ attribute: 'strength' },
					{ edge: 'rapid-recharge' },
					{ skills: ['fighting'] },
					{ skills: ['notice'] },
					{
						skills: [
							{ id: 'shooting', specialization: 'Pistol, Self-loading' },
							{ id: 'shooting', specialization: 'Long Gun, Manual' }
						]
					}
				]
			},
			augmentations: [{ id: 'enhanced-vision', type: 'cyber' }],
			worn: { armor: ['leather-jacket'] },
			gear: [
				'Bowie knife',
				'sawed-off shotgun',
				'Glock 9mm',
				'pepper spray',
				'Republic battle rifle with GL',
				'gris-gris conjure bag',
				'thirteen candles',
				'a shrine rug',
				'NVGs'
			],
			approvals: [
				{
					ref: 'edge:been-to-the-crossroads',
					reason: 'Section 16 sets Been to the Crossroads in her build.'
				},
				{
					ref: 'power:scrying',
					reason:
						"Section 16 sets scrying (HC) among her powers; Section 6 allows HC powers by New Powers with the GM's agreement."
				}
			]
		},
		now: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 6, smarts: 6, spirit: 8, strength: 6, vigor: 6 },
					coreSkill: 'driving',
					skills: [
						{ id: 'faith', die: 6, specializations: [] },
						{ id: 'fighting', die: 6, specializations: ['Short Blade'] },
						{ id: 'healing', die: 4, specializations: [] },
						{ id: 'notice', die: 6, specializations: [] },
						{ id: 'occult', die: 6, specializations: [] },
						{ id: 'repair', die: 4, specializations: ['Weapons'] },
						{
							id: 'shooting',
							die: 6,
							specializations: ['Long Gun, Self-loading', 'Pistol, Self-loading']
						},
						{ id: 'stealth', die: 6, specializations: [] },
						{ id: 'thievery', die: 6, specializations: [] }
					],
					hindrances: [
						{ id: 'heroic' },
						{ id: 'talisman', major: false, text: 'her gris-gris bag' },
						{ id: 'wanted', major: false }
					],
					hindrancePoints: { attributes: 1, edges: 1, skills: 0 },
					edges: [
						{
							id: 'arcane-background',
							choice: 'voodooist',
							powers: ['fury-of-the-petro-loa', 'havoc']
						},
						{ id: 'alertness' }
					]
				},
				advances: [
					{ attribute: 'agility' },
					{ skills: ['faith', 'repair'] },
					{ edge: 'attractive' },
					{ attribute: 'spirit' },
					{ skills: ['faith', 'fighting'] },
					{ powers: ['detect-conceal-arcana', 'scrying'], edge: 'new-powers' },
					{ edge: 'holy-unholy-warrior' },
					{ attribute: 'agility' },
					{ skills: ['fighting', 'persuasion'] },
					{ powers: ['puppet', 'zombie'], edge: 'new-powers' },
					{ edge: 'rapid-recharge' },
					{ attribute: 'smarts' },
					{ edge: 'dodge' },
					{ edge: 'power-points' },
					{ edge: 'level-headed' },
					{ attribute: 'spirit' },
					{ skills: ['faith', 'notice'] },
					{ edge: 'been-to-the-crossroads' }
				],
				note: "From the player's December 2026 sheet, Advance by Advance."
			},
			augmentations: [{ id: 'enhanced-vision', type: 'cyber' }],
			worn: { armor: ['leather-jacket'] },
			gear: [
				'Bowie knife',
				'sawed-off shotgun',
				'Glock 9mm',
				'pepper spray',
				'Republic battle rifle with GL',
				'gris-gris conjure bag',
				'thirteen candles',
				'a shrine rug',
				'NVGs'
			],
			approvals: [
				{
					ref: 'edge:been-to-the-crossroads',
					reason: 'Been to the Crossroads is Advance 18 on her own sheet, and Section 16 has it.'
				},
				{
					ref: 'power:scrying',
					reason:
						"Section 16 sets scrying (HC) among her powers; Section 6 allows HC powers by New Powers with the GM's agreement."
				}
			]
		}
	},
	'blessed-healer': {
		was: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 4, smarts: 10, spirit: 12, strength: 4, vigor: 4 },
					coreSkill: 'riding',
					skills: [
						{ id: 'faith', die: 12, specializations: [] },
						{ id: 'healing', die: 8, specializations: [] },
						{ id: 'science', die: 10, specializations: ['Biology'] },
						{ id: 'survival', die: 8, specializations: [] }
					],
					hindrances: [{ id: 'clueless' }, { id: 'driven', major: false }, { id: 'loyal' }],
					hindrancePoints: { attributes: 2, edges: 0, skills: 0 },
					edges: [
						{
							id: 'arcane-background',
							choice: 'blessed',
							powers: ['holy-symbol', 'boost-lower-trait', 'detect-conceal-arcana']
						}
					]
				},
				advances: [
					{ edge: 'brave' },
					{ edge: 'healer' },
					{ skills: ['healing', 'survival'] },
					{ powers: ['healing'], edge: 'new-powers' }
				]
			},
			augmentations: [],
			worn: { armor: [] },
			gear: ['medic kit', 'surgical kit', 'a holy symbol', 'a light pistol'],
			approvals: []
		},
		now: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 4, smarts: 8, spirit: 10, strength: 6, vigor: 6 },
					coreSkill: 'driving',
					skills: [
						{ id: 'faith', die: 10, specializations: [] },
						{ id: 'healing', die: 8, specializations: [] },
						{ id: 'science', die: 8, specializations: ['Biology'] },
						{ id: 'survival', die: 8, specializations: [] },
						{ id: 'notice', die: 6, specializations: [] },
						{ id: 'persuasion', die: 6, specializations: [] }
					],
					hindrances: [{ id: 'clueless' }, { id: 'driven', major: false }, { id: 'loyal' }],
					hindrancePoints: { attributes: 2, edges: 0, skills: 0 },
					edges: [
						{
							id: 'arcane-background',
							choice: 'blessed',
							powers: ['holy-symbol', 'boost-lower-trait', 'detect-conceal-arcana']
						}
					]
				},
				advances: [
					{ attribute: 'spirit' },
					{ edge: 'brave' },
					{ edge: 'healer' },
					{ attribute: 'smarts' },
					{ powers: ['healing', 'dispel'], edge: 'new-powers' },
					{ skills: ['faith', 'healing'] },
					{ skills: ['science', 'survival'] },
					{ attribute: 'agility' },
					{ skills: ['athletics', { id: 'shooting', specialization: 'Long Gun, Manual' }] },
					{ skills: ['shooting', 'stealth'] },
					{ skills: ['persuasion', { id: 'shooting', specialization: 'Pistol, Self-loading' }] },
					{ attribute: 'vigor' }
				],
				note: "From the player's 2022 handout, which lists no Advances; the order is a reconstruction. Six are open."
			},
			augmentations: [],
			worn: { armor: ['kevlar-vest', 'kevlar-riding-jacket'] },
			gear: [
				'pump-action shotgun',
				'M2022 handgun',
				'medic kit',
				'surgical kit',
				'a holy symbol',
				'leather riding chaps'
			],
			approvals: []
		}
	},
	'don-wulf': {
		was: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 8, smarts: 6, spirit: 6, strength: 8, vigor: 4 },
					coreSkill: 'driving',
					skills: [
						{ id: 'athletics', die: 8, specializations: [] },
						{ id: 'battle', die: 6, specializations: [] },
						{ id: 'driving', die: 4, specializations: [] },
						{ id: 'fighting', die: 8, specializations: ['Unarmed'] },
						{ id: 'intimidation', die: 6, specializations: [] },
						{ id: 'notice', die: 6, specializations: [] },
						{ id: 'persuasion', die: 6, specializations: [] },
						{ id: 'shooting', die: 8, specializations: ['Long Gun, Self-loading'] },
						{ id: 'stealth', die: 6, specializations: [] },
						{ id: 'survival', die: 6, specializations: [] }
					],
					hindrances: [
						{ id: 'vow', major: true, text: 'Radio Hill and its law' },
						{ id: 'vengeful', major: false },
						{ id: 'secret', major: false }
					],
					hindrancePoints: { attributes: 1, edges: 0, skills: 2 },
					edges: [{ id: 'command' }]
				},
				advances: [
					{ attribute: 'vigor' },
					{ edge: 'brawny' },
					{ skills: ['shooting'] },
					{ attribute: 'spirit' },
					{ edge: 'marksman' },
					{ edge: 'combat-reflexes' },
					{ skills: ['intimidation', { id: 'language', text: 'Spanish' }] },
					{ attribute: 'vigor' },
					{ edge: 'crack-shot' },
					{ edge: 'command-presence' },
					{ skills: ['shooting'] },
					{ attribute: 'strength' },
					{ edge: 'brawler' },
					{ edge: 'inspire' },
					{ skills: ['fighting'] },
					{
						skills: [
							{ id: 'shooting', specialization: 'Pistol, Self-loading' },
							{ id: 'shooting', specialization: 'Support Weapons' }
						]
					}
				]
			},
			augmentations: [
				{ id: 'toughness', type: 'biotech' },
				{ id: 'toughness', type: 'biotech' },
				{ id: 'adrenal-surge', type: 'biotech' }
			],
			worn: { armor: ['republic-concealable-armor'] },
			gear: [
				'Republic battle rifle with underbarrel GL',
				'Republic AA-12 with hardened-silver flechettes, disguised as a standard AA-12',
				'Republic auto shotgun disguised as a 12-gauge pump',
				'Republic handgun',
				'Republic subcompact',
				'silvered bayonet',
				'TALOS suit',
				'Kevlar vest, plates, and helmet',
				"sheriff's badge",
				'cowboy hat and duster',
				'six bird drones',
				'ring against scrying',
				'wolfshead necklace',
				'silver ammunition and a pound of scrap silver'
			],
			approvals: [
				{ ref: 'armor:republic-concealable-armor', reason: 'Section 16 issues it to him.' }
			]
		},
		now: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 10, smarts: 6, spirit: 6, strength: 6, vigor: 6 },
					coreSkill: 'driving',
					skills: [
						{ id: 'athletics', die: 6, specializations: [] },
						{ id: 'battle', die: 6, specializations: [] },
						{ id: 'fighting', die: 8, specializations: ['Unarmed'] },
						{ id: 'intimidation', die: 6, specializations: [] },
						{ id: 'language', die: 4, specializations: [], text: 'Spanish' },
						{ id: 'notice', die: 6, specializations: [] },
						{
							id: 'shooting',
							die: 10,
							specializations: ['Long Gun, Self-loading', 'Pistol, Self-loading']
						}
					],
					hindrances: [
						{ id: 'vow', major: true, text: 'Radio Hill and its law' },
						{ id: 'vengeful', major: false },
						{ id: 'secret', major: false }
					],
					hindrancePoints: { attributes: 2, edges: 0, skills: 0 },
					edges: [{ id: 'brawny' }]
				},
				advances: [
					{ attribute: 'spirit' },
					{ edge: 'command' },
					{ edge: 'soldier' },
					{ attribute: 'smarts' },
					{ edge: 'natural-leader' },
					{ edge: 'combat-reflexes' },
					{ edge: 'marksman' },
					{ attribute: 'vigor' },
					{ edge: 'command-presence' },
					{ skills: ['fighting', 'battle'] },
					{ skills: ['intimidation', 'stealth'] },
					{ attribute: 'vigor' },
					{ edge: 'hold-the-line' },
					{ edge: 'inspire' },
					{ edge: 'crack-shot' },
					{ attribute: 'strength' },
					{ edge: 'sidekick' },
					{ attribute: 'spirit' }
				],
				note: 'The first 18 Advances of his Roll20 sheet. It does not say which attributes and skills were raised, so those are open to correction.'
			},
			augmentations: [
				{ id: 'attribute-increase', choice: 'strength', type: 'biotech' },
				{ id: 'skill-bonus', choice: 'shooting', type: 'biotech' },
				{ id: 'skill-bonus', choice: 'fighting', type: 'biotech' },
				{ id: 'skill-bonus', choice: 'athletics', type: 'biotech' }
			],
			worn: { armor: ['republic-concealable-armor'] },
			gear: [
				'Republic battle rifle with underbarrel GL',
				'Republic AA-12 with hardened-silver flechettes, disguised as a standard AA-12',
				'Republic auto shotgun disguised as a 12-gauge pump',
				'Republic handgun',
				'Republic subcompact',
				'silvered bayonet',
				'TALOS suit',
				'Kevlar vest, plates, and helmet',
				"sheriff's badge",
				'cowboy hat and duster',
				'six bird drones',
				'ring against scrying',
				'wolfshead necklace',
				'silver ammunition and a pound of scrap silver'
			],
			approvals: [
				{ ref: 'armor:republic-concealable-armor', reason: 'Section 16 issues it to him.' }
			]
		}
	},
	'lars-jorgenson': {
		was: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 10, smarts: 6, spirit: 8, strength: 4, vigor: 4 },
					coreSkill: 'riding',
					skills: [
						{ id: 'athletics', die: 6, specializations: [] },
						{ id: 'faith', die: 8, specializations: [] },
						{ id: 'fighting', die: 8, specializations: ['Short Blade'] },
						{ id: 'healing', die: 4, specializations: [] },
						{ id: 'notice', die: 6, specializations: [] },
						{ id: 'persuasion', die: 8, specializations: [] },
						{ id: 'shooting', die: 10, specializations: ['Long Gun, Self-loading'] },
						{ id: 'stealth', die: 8, specializations: [] }
					],
					hindrances: [
						{ id: 'bad-eyes', major: true },
						{ id: 'cant-swim' },
						{ id: 'mild-mannered' }
					],
					hindrancePoints: { attributes: 1, edges: 0, skills: 2 },
					edges: [
						{
							id: 'arcane-background',
							choice: 'shaman',
							powers: ['boost-lower-trait', 'wilderness-walk']
						}
					]
				},
				advances: [
					{ attribute: 'spirit' },
					{ skills: ['faith', 'persuasion'] },
					{ edge: 'luck' },
					{ attribute: 'spirit' },
					{ skills: ['faith', 'survival'] },
					{ edge: 'marksman' },
					{ powers: ['empathy', 'shape-change'], edge: 'new-powers' },
					{ attribute: 'strength' },
					{ edge: 'crack-shot' },
					{ powers: ['banish'], edge: 'new-powers' },
					{ skills: ['healing', 'survival'] },
					{ attribute: 'vigor' },
					{ edge: 'hard-to-kill' },
					{ edge: 'assassin' },
					{ edge: 'double-tap' },
					{ attribute: 'agility' },
					{ skills: ['shooting', 'stealth'] },
					{
						skills: [
							{ id: 'shooting', specialization: 'Long Gun, Manual' },
							{ id: 'shooting', specialization: 'Pistol, Self-loading' }
						]
					}
				]
			},
			augmentations: [
				{ id: 'attribute-increase', choice: 'vigor', type: 'biotech' },
				{ id: 'skill-bonus', choice: 'shooting', type: 'cyber' },
				{ id: 'skill-bonus', choice: 'shooting', type: 'cyber' }
			],
			worn: { armor: ['kevlar-vest'] },
			gear: [
				'ASR 2022 suppressed sniper rifle with thermal scope',
				'six magazines of ordinary rounds and six of silver',
				'M2022 handgun with a red dot',
				'a knife',
				'Kevlar helmet',
				'load-bearing harness',
				'thermal monocular',
				'medic kit'
			],
			approvals: []
		},
		now: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 6, smarts: 6, spirit: 8, strength: 6, vigor: 6 },
					coreSkill: 'riding',
					skills: [
						{ id: 'athletics', die: 6, specializations: [] },
						{ id: 'faith', die: 8, specializations: [] },
						{ id: 'fighting', die: 6, specializations: ['Short Blade'] },
						{ id: 'healing', die: 6, specializations: [] },
						{ id: 'notice', die: 6, specializations: [] },
						{ id: 'persuasion', die: 6, specializations: [] },
						{
							id: 'shooting',
							die: 6,
							specializations: ['Long Gun, Self-loading', 'Pistol, Self-loading']
						},
						{ id: 'stealth', die: 6, specializations: [] },
						{ id: 'survival', die: 4, specializations: [] }
					],
					hindrances: [
						{ id: 'bad-eyes', major: true },
						{ id: 'cant-swim' },
						{ id: 'mild-mannered' }
					],
					hindrancePoints: { attributes: 1, edges: 1, skills: 0 },
					edges: [
						{
							id: 'arcane-background',
							choice: 'shaman',
							powers: ['boost-lower-trait', 'wilderness-walk']
						},
						{ id: 'luck' }
					]
				},
				advances: [
					{ attribute: 'spirit' },
					{ skills: ['faith', 'persuasion'] },
					{ powers: ['empathy', 'shape-change'], edge: 'new-powers' },
					{ attribute: 'agility' },
					{ skills: ['fighting', 'shooting'] },
					{ edge: 'marksman' },
					{ edge: 'power-points' },
					{ attribute: 'spirit' },
					{ skills: ['faith', 'persuasion'] },
					{ powers: ['banish', 'deflection'], edge: 'new-powers' },
					{ edge: 'power-points' },
					{ attribute: 'agility' },
					{ edge: 'hard-to-kill' },
					{ skills: ['shooting', 'stealth'] },
					{ edge: 'crack-shot' },
					{ edge: 'assassin' },
					{ attribute: 'agility' },
					{ edge: 'double-tap' }
				],
				note: "The first 18 Advances of the player's December 2026 sheet, in order."
			},
			augmentations: [
				{ id: 'attribute-increase', choice: 'vigor', type: 'biotech' },
				{ id: 'skill-bonus', choice: 'shooting', type: 'cyber' },
				{ id: 'skill-bonus', choice: 'shooting', type: 'cyber' }
			],
			worn: { armor: ['kevlar-vest'] },
			gear: [
				'ASR 2022 suppressed sniper rifle with thermal scope',
				'six magazines of ordinary rounds and six of silver',
				'M2022 handgun with a red dot',
				'a knife',
				'Kevlar helmet',
				'load-bearing harness',
				'thermal monocular',
				'medic kit'
			],
			approvals: []
		}
	},
	'sven-gheit-martel': {
		was: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 10, smarts: 6, spirit: 8, strength: 4, vigor: 4 },
					coreSkill: 'riding',
					skills: [
						{ id: 'athletics', die: 6, specializations: [] },
						{ id: 'faith', die: 8, specializations: [] },
						{ id: 'fighting', die: 8, specializations: ['Long Blade'] },
						{ id: 'notice', die: 6, specializations: [] },
						{ id: 'shooting', die: 10, specializations: ['Long Gun, Self-loading'] },
						{ id: 'stealth', die: 10, specializations: [] },
						{ id: 'survival', die: 4, specializations: [] },
						{ id: 'thievery', die: 4, specializations: [] }
					],
					hindrances: [{ id: 'code-of-honor' }, { id: 'loyal' }, { id: 'vengeful', major: false }],
					hindrancePoints: { attributes: 1, edges: 0, skills: 2 },
					edges: [
						{
							id: 'arcane-background',
							choice: 'blessed',
							powers: ['holy-symbol', 'protection', 'smite']
						}
					]
				},
				advances: [
					{ edge: 'champion' },
					{ attribute: 'strength' },
					{ skills: ['shooting'] },
					{ attribute: 'vigor' },
					{ edge: 'marksman' },
					{ edge: 'combat-reflexes' },
					{ skills: ['faith'] },
					{ attribute: 'strength' },
					{ edge: 'crack-shot' },
					{ edge: 'holy-unholy-warrior' },
					{ edge: 'double-tap' },
					{ attribute: 'vigor' },
					{ skills: ['stealth'] },
					{ skills: ['fighting', 'thievery'] },
					{ skills: ['athletics', 'thievery'] },
					{
						skills: [
							{ id: 'shooting', specialization: 'Pistol, Self-loading' },
							{ id: 'shooting', specialization: 'Support Weapons' }
						]
					}
				]
			},
			augmentations: [
				{ id: 'attribute-increase', choice: 'agility', type: 'cyber' },
				{ id: 'skill-bonus', choice: 'shooting', type: 'cyber' },
				{ id: 'data-jack', type: 'cyber' }
			],
			worn: { armor: ['ceramic-inserts'], shield: 'large-shield' },
			gear: [
				"Mick Fraser's Crusader sword (Str+d8, AP 3; performs as silver)",
				'large polymer shield',
				'M2022 battle rifle with GL',
				'M2022 handgun',
				'HK MP5A5',
				'ASR 2022 sniper rifle',
				'Republic battle rifle',
				'Kevlar helmet',
				'Kevlar riding jeans',
				'stealth suit'
			],
			approvals: []
		},
		now: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 8, smarts: 6, spirit: 8, strength: 6, vigor: 4 },
					coreSkill: 'riding',
					skills: [
						{ id: 'athletics', die: 6, specializations: [] },
						{ id: 'faith', die: 4, specializations: [] },
						{ id: 'fighting', die: 8, specializations: ['Long Blade'] },
						{ id: 'notice', die: 6, specializations: [] },
						{ id: 'shooting', die: 8, specializations: ['Long Gun, Self-loading'] },
						{ id: 'stealth', die: 8, specializations: [] },
						{ id: 'survival', die: 6, specializations: [] },
						{ id: 'thievery', die: 6, specializations: [] }
					],
					hindrances: [{ id: 'code-of-honor' }, { id: 'loyal' }, { id: 'vengeful', major: false }],
					hindrancePoints: { attributes: 1, edges: 1, skills: 0 },
					edges: [{ id: 'brave' }, { id: 'ambidextrous' }]
				},
				advances: [
					{ edge: 'champion' },
					{ edge: 'quick' },
					{ attribute: 'vigor' },
					{ attribute: 'agility' },
					{ edge: 'combat-reflexes' },
					{ edge: 'marksman' },
					{ edge: 'dodge' },
					{
						choice: 'blessed',
						powers: ['holy-symbol', 'protection', 'smite'],
						edge: 'arcane-background'
					},
					{ edge: 'soldier' },
					{ edge: 'thief' },
					{ skills: ['faith', 'athletics'] },
					{ attribute: 'agility' },
					{ edge: 'holy-unholy-warrior' },
					{ skills: ['shooting', 'stealth'] },
					{ skills: ['faith', 'thievery'] },
					{ skills: ['thievery', { id: 'shooting', specialization: 'Pistol, Self-loading' }] },
					{ skills: ['shooting', 'stealth'] },
					{ edge: 'crack-shot' }
				],
				note: 'From his Roll20 sheet, which does not number the Advances; the order is a reconstruction.'
			},
			augmentations: [
				{ id: 'attribute-increase', choice: 'vigor', type: 'cyber' },
				{ id: 'skill-bonus', choice: 'shooting', type: 'cyber' },
				{ id: 'skill-bonus', choice: 'shooting', type: 'cyber' }
			],
			worn: { armor: ['ceramic-inserts'], shield: 'large-shield' },
			gear: [
				"Mick Fraser's Crusader sword (Str+d8, AP 3; performs as silver)",
				'large polymer shield',
				'M2022 battle rifle with GL',
				'M2022 handgun',
				'HK MP5A5',
				'ASR 2022 sniper rifle',
				'Republic battle rifle',
				'Kevlar helmet',
				'Kevlar riding jeans',
				'stealth suit'
			],
			approvals: []
		}
	},
	'waylon-hamrick': {
		was: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 10, smarts: 8, spirit: 6, strength: 4, vigor: 4 },
					coreSkill: 'driving',
					skills: [
						{ id: 'athletics', die: 8, specializations: [] },
						{ id: 'driving', die: 8, specializations: [] },
						{ id: 'notice', die: 6, specializations: [] },
						{ id: 'piloting', die: 10, specializations: ['Rotary'] },
						{ id: 'repair', die: 6, specializations: ['Engines'] },
						{ id: 'shooting', die: 10, specializations: ['Long Gun, Self-loading'] },
						{ id: 'stealth', die: 8, specializations: [] }
					],
					hindrances: [{ id: 'impulsive' }, { id: 'mean' }, { id: 'loyal' }],
					hindrancePoints: { attributes: 1, edges: 0, skills: 2 },
					edges: [{ id: 'ace' }]
				},
				advances: [
					{ attribute: 'agility' },
					{ skills: [{ id: 'fighting', specialization: 'Short Blade' }, 'hacking'] },
					{ edge: 'fleet-footed' },
					{ attribute: 'vigor' },
					{ edge: 'combat-reflexes' },
					{ edge: 'dodge' },
					{ skills: ['fighting', 'hacking'] },
					{ attribute: 'vigor' },
					{ skills: ['fighting', 'hacking'] },
					{ skills: ['thievery', 'survival'] },
					{ skills: ['thievery', 'notice'] },
					{ attribute: 'strength' },
					{ skills: ['thievery', 'repair'] },
					{ skills: ['athletics', 'driving'] },
					{ skills: ['stealth', 'shooting'] },
					{
						skills: [
							{ id: 'shooting', specialization: 'Pistol, Self-loading' },
							{ id: 'shooting', specialization: 'Support Weapons' }
						]
					}
				]
			},
			augmentations: [],
			worn: { armor: ['kevlar-riding-jacket'] },
			gear: [
				'M2022 battle rifle with GL (Wear 1)',
				'M2022 handgun',
				'compact concealable handgun',
				'silver bayonet',
				'grenades',
				'lockpicks',
				'winter gear',
				'rifle and pistol magazines loaded with silver'
			],
			approvals: []
		},
		now: {
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 10, smarts: 6, spirit: 6, strength: 6, vigor: 4 },
					coreSkill: 'driving',
					skills: [
						{ id: 'athletics', die: 8, specializations: [] },
						{ id: 'fighting', die: 8, specializations: ['Short Blade'] },
						{ id: 'notice', die: 6, specializations: [] },
						{ id: 'repair', die: 6, specializations: ['Engines'] },
						{
							id: 'shooting',
							die: 10,
							specializations: ['Long Gun, Self-loading', 'Pistol, Self-loading', 'Support Weapons']
						},
						{ id: 'stealth', die: 6, specializations: [] },
						{ id: 'survival', die: 4, specializations: [] },
						{ id: 'thievery', die: 4, specializations: [] }
					],
					hindrances: [{ id: 'impulsive' }, { id: 'mean' }, { id: 'loyal' }],
					hindrancePoints: { attributes: 1, edges: 0, skills: 2 },
					edges: [{ id: 'fleet-footed' }]
				},
				advances: [
					{ attribute: 'smarts' },
					{ skills: ['hacking', 'driving'] },
					{ skills: ['hacking', 'stealth'] },
					{ attribute: 'smarts' },
					{ skills: [{ id: 'piloting', specialization: 'Rotary' }, 'repair'] },
					{ edge: 'dodge' },
					{ edge: 'combat-reflexes' },
					{ attribute: 'agility' },
					{ skills: ['repair', 'athletics'] },
					{ skills: ['driving', 'piloting'] },
					{ edge: 'ace' },
					{ attribute: 'spirit' },
					{ skills: ['shooting', 'piloting'] },
					{ skills: ['survival', 'thievery'] },
					{ skills: ['survival', 'thievery'] },
					{ attribute: 'vigor' },
					{ skills: ['piloting', 'driving'] },
					{ attribute: 'vigor' }
				],
				note: 'The first 18 Advances of his Roll20 sheet, in order.'
			},
			augmentations: [],
			worn: { armor: ['kevlar-riding-jacket'] },
			gear: [
				'M2022 battle rifle with GL (Wear 1)',
				'M2022 handgun',
				'compact concealable handgun',
				'silver bayonet',
				'grenades',
				'lockpicks',
				'winter gear',
				'rifle and pistol magazines loaded with silver'
			],
			approvals: []
		}
	}
};

/**
 * For migration 11: the healer again, as rebuilt on 22 December 2026 from a sheet without Advances,
 * and as rebuilt the next day from the Hero Lab file that records them. The gear is the same.
 */
const healer = REBUILT['blessed-healer']!.now;
export const REBUILT_HEALER: typeof REBUILT = {
	'blessed-healer': {
		was: healer,
		now: {
			...healer,
			build: {
				mode: 'ledger',
				creation: {
					attributes: { agility: 6, smarts: 8, spirit: 8, strength: 6, vigor: 6 },
					coreSkill: 'driving',
					skills: [
						{ id: 'athletics', die: 6, specializations: [] },
						{ id: 'faith', die: 4, specializations: [] },
						{ id: 'healing', die: 8, specializations: [] },
						{ id: 'science', die: 8, specializations: ['Biology'] },
						{
							id: 'shooting',
							die: 6,
							specializations: ['Long Gun, Manual', 'Pistol, Self-loading']
						},
						{ id: 'stealth', die: 6, specializations: [] },
						{ id: 'survival', die: 8, specializations: [] }
					],
					hindrances: [{ id: 'clueless' }, { id: 'driven', major: false }, { id: 'loyal' }],
					hindrancePoints: { attributes: 2, edges: 0, skills: 0 },
					edges: [{ id: 'healer' }]
				},
				advances: [
					{ attribute: 'smarts' },
					{ skills: ['healing', 'science'] },
					{ edge: 'brave' },
					{ attribute: 'vigor' },
					{ edge: 'fast-healer' },
					{
						edge: 'arcane-background',
						choice: 'blessed',
						powers: ['holy-symbol', 'healing', 'boost-lower-trait']
					},
					{ skills: ['faith', 'persuasion'] },
					{ attribute: 'spirit' },
					{ skills: ['faith', 'survival'] },
					{ edge: 'power-points' },
					{ skills: ['faith', 'notice'] },
					{ attribute: 'spirit' },
					{ skills: ['faith', 'persuasion'] },
					{ edge: 'new-powers', powers: ['detect-conceal-arcana', 'dispel'] }
				],
				note: "From the player's 2021 Hero Lab file, Advance by Advance. Fast Healer stands in for Medic, which is not used here. Four are open."
			}
		}
	}
};
