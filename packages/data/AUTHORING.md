# Writing rules data

Rules data lives in `layers/<layer>/*.yaml`. A ruleset applies its layers in order
(`src/rulesets.ts`): `swade`, `dlww`, `dlwc`, `hc`, `fc`, `sfc`, then the house layer
`apoc-2046-v2.0`. `pnpm --filter @sw-char/data build` compiles them to `compiled/*.json`.

## The one rule about text

**No book prose goes into this repository.** A record holds mechanics, a citation, and a
one-line `summary` **in our own words**. Never copy a book's sentence or its summary-table
cell, even a short one; restate the mechanic plainly ("+2 Parry against ranged attacks; −2 to
be hit" style is fine, a sentence lifted from the book is not). Keep summaries under about 160
characters. Game terms (Shaken, Wild Attack, Raise) are fine. Do not add any other prose field.

## File format

```yaml
layer: swade # must match the folder name
items: # each item is added; ids must be unique within a kind, across every layer
  - id: alertness
    name: Alertness
    kind: edge
    category: background
    source: { book: SWADE, page: 37 }
    provenance: SWADE
    requirements: [rank>=novice]
    summary: +2 to Notice rolls.
ops: [] # house layers only: ban, restrict, patch, replace, add
```

## Ids

Kebab-case of the printed name: lower-case, apostrophes and periods dropped, every other run
of non-letters becomes one hyphen. `Improved Arcane Resistance` → `improved-arcane-resistance`;
`Boost/Lower Trait` → `boost-lower-trait`; `Don't Get 'im Riled!` → `dont-get-im-riled`;
`Warrior's Gift` → `warriors-gift`. If two books print different things under one name, the
later book's id gets its book as a suffix (`quick-draw-dlww`). Two kinds may share an id (the
skill `psionics` and the Arcane Background `psionics`); an op on such an id must give `kind`.

Fixed ids other layers rely on:

- Attributes: `agility smarts spirit strength vigor`.
- Arcane Backgrounds: SWADE `magic miracles psionics weird-science gifted`; DLWW `blessed
shaman`; DLWC `voodooist witch`.
- The SWADE Edge `arcane-background` (with `takes: arcane-background`) is the Edge every
  background uses; Deadlands' "Arcane Background (Blessed)" is that Edge, not a new one.

## Common fields

| Field          | Required | Notes                                                                 |
| -------------- | -------- | --------------------------------------------------------------------- |
| `id`, `name`   | yes      | `name` as printed                                                     |
| `kind`         | yes      | see below                                                             |
| `source`       | yes      | `{ book, page }`, the **printed** page number (the folio at the foot) |
| `provenance`   | yes      | `SWADE`, `DL` (both Deadlands books), `HC`, `FC`, `SFC`, `SPC`        |
| `summary`      | yes      | our words, one line                                                   |
| `requirements` | no       | DSL strings, all must hold                                            |
| `effects`      | no       | DSL strings, **only** sheet changes                                   |
| `access`       | no       | `open` (default) or `gm` (needs the GM's agreement)                   |
| `creationOnly` | no       | `true` for things taken only at creation                              |
| `visibility`   | no       | `player` (default; `gm` for abilities) or `gm`                        |
| `needsReview`  | no       | `true` when you are unsure of a mechanic; say why in your report      |

Book codes: `SWADE DLWW DLWC HC FC SFC SPC`. Page offsets differ by book and edition, so
read the printed folio on the page rather than computing it from the PDF page.

## Kinds

- `attribute`: common fields only.
- `skill`: `attribute` (linked attribute id), `core` (true for SWADE's core skills),
  `arcane` (true for arcane skills), `specialized` (leave false; the house layer sets it).
- `edge`: `category` (`background combat leadership power professional social weird legendary
harrowed cyber`); `improves` (id of the Edge it improves, for Improved/Very/Great Edges);
  `repeatable: true` if it may be taken more than once; `takes` if it names a choice
  (`arcane-background`, `skill`, `trait`, `power`, `text`).
- `hindrance`: `severity` (`minor`, `major`, `minor-or-major`); for `minor-or-major`, `effects`
  are the Minor version's and `effectsMajor` the Major's; `takes: text` if it names something
  (Phobia, Vow).
- `ability`: a monstrous ability (SWADE pp. 175-178), `visibility: gm` unless stated. `takes` is
  `number` (Size, Armor, Fear, Flight) or `text` (Weakness, Bite); `label` says how it prints
  (`Size {n}`, `Armor {+n}`, `Weakness ({text})`). Effects count once per point of the number, so
  Size's effect is `size +1`. The creatures themselves are in `packages/engine/fixtures/bestiary`.
- `power`: `rank` (`novice`…`legendary`), `pp` (number, or text such as `special` or `1-3`),
  `range` (`Sm`, `Touch`, `Self`, `Sm x2`, `Cone`…), `duration` (`I`, `5`, `1 hour`, `10 min`,
  `S`…), `modifiers` (leave empty unless asked: list of `{ id, name, cost }`).
- `arcane-background`: `skill` (skill id), `startingPowers`, `startingPp`, `powerList` (`any`
  or a list of power ids), `requiredPowers` (power ids every member starts with).
- `augmentation`: `strain`, `maxRanks` (how many times it may be installed; `U` → 99),
  `takes` (`attribute`, `skill` or `text` when the implant names a choice). No dollar cost:
  implants are not bought in Apocalypto. Effects that depend on the choice (Attribute Increase
  raises the chosen attribute) go in the summary; the engine applies them from `takes`.

- `vehicle-frame`: the bare hull for `minSize` to `maxSize`: `handling`, `toughness`, `maxArmor`,
  `wounds`, `crew`, `energyDays`, `slotsPerSize`, `scale`.
- `locomotion`: `speedRating`; `aircraft: true` for what flies; `minMph` if it cannot hover.
- `vehicle-mod`: `group`; `slots` each time (a number, or `half`, `size` or `-half` of Size; below zero
  gives slots back); `max` (`null` for no limit); `dev` (1 unless stated); `area` for the Mods a maker
  may be ahead in; `minSize`, `maxSize`, `locomotion`; `excludes` (one of the two is enough);
  `needsOne`; `takes: text`. The engine knows by id what a Mod does to the numbers: no `effects`.
- `vehicle-weapon`: `slots` and `minSize`, or `slotsOf` a weapon that has them; `heavyWeapon` always;
  `damage` or `modes`; `notes`, on it or on a mode, print in the weapons table. `replacedBy` names the campaign profiles used in its place.
- `vehicle-load`: what one load slot may hold: `weapon`, and `cancels` for Mods it stops.

**What the campaign does not allow in vehicles is left out, not banned.** Bans are listed by name in
both compiled files, and nobody may see these (GM ruling, 28 December 2026). Of what is above Dev I
only Artificial Intelligence is in. Ask Matt before adding any other; a test holds to this.

## Improved Edges

An Improved, Very or Great Edge requires its base Edge, sets `improves`, and its `effects` are
only the **additional** change over the base, because a character who has it has both: Block is
`parry +1` and Improved Block is another `parry +1`, for +2 in all.

- `weapon`, `armor`, `gear`, `background`: see `src/schema.ts`. For gear, `carried: false` is what bears
  itself or goes on a horse, and `aliases` are other words a gear list may use. For armor, `includes` names the
  vest that is part of a set of inserts, and `powered` is armor that bears its own weight.

## Requirements DSL

Each string must hold; `|` inside one string means "or". Ranks are written as a requirement
(`rank>=novice` for Novice Edges too, so every Edge states its Rank).

```
rank>=seasoned                 novice seasoned veteran heroic legendary
agility>=d8                    agility smarts spirit strength vigor; d4..d12, d12+1
skill:fighting>=d8             skill by id
arcane>=d8                     "arcane skill d8+": whatever the character's background uses
edge:marksman                  has the Edge
hindrance:elderly              has the Hindrance
ab:any   ab:witch              has an Arcane Background (any / that one)
power:teleport                 knows the power
wildcard                       Wild Card only
gm:<free text>                 anything else: the GM judges it
!edge:x !hindrance:x !ab:x     must not have
```

"Fighting d8 or Shooting d8" is `skill:fighting>=d8 | skill:shooting>=d8`. "Arcane Background
(Witch)" is `ab:witch`. A requirement on a background's own Edge ("Arcane Background
(Miracles)") is `ab:miracles`. Anything the DSL cannot say goes in `gm:`.

## Effects DSL

Effects are **only** what changes the character sheet's numbers: everything situational (+2 to
Notice rolls, a free reroll, ignore a penalty) stays in the summary and gets no effect.

```
parry +1   toughness +1   size +1   pace +2   runningdie +1   pp +5   powers +2
armor +2   bennies +1     strainlimit +2   minstrstep +1
step:agility +1                one die type up on an attribute or skill
bonus:shooting +1              flat bonus on a trait (d12+1)
```

Size changes Toughness by itself; do not also write `toughness +1` for Brawny (`size +1`).
`minstrstep +1` is "treat Strength one die type higher for Minimum Strength and Encumbrance";
`wornstrstep -1` is the same for the Minimum Strength of armor and worn gear alone (Obese).
Effects that depend on circumstances (with a shield, while Shaken) are not effects.

## Bearing on a fight

Every Edge, Hindrance, ability and implant in play has a `combat` field: when the fight page
should bring it to mind. A test fails if one is left out.

```yaml
combat: [attack, damage]
```

- `attack`, `attacked`: its own attack, or one against it. `damage`, `hurt`: the damage it
  does, or takes.
- `soak`, `recover` (from Shaken or Stunned), `down` (Incapacitation, Bleeding Out), `fear`,
  `test`, `tested`, `cast`, `heal`, `turn` (cards, movement, actions), `roll` (any other roll).
- `combat: []` means it has been looked at and has no bearing on a fight.

The rolls change by themselves only for those in `AUTOMATED`, in
`packages/engine/src/combat/fighter.ts`. The rest are shown beside the roll with their summary,
for the GM to apply.

Armor with a plate that can crack has `breaks`: a high-velocity round it stops ruins it on this
or less on a d6.

## Checking your work

```
pnpm --filter @sw-char/data check-layer <layer>   # schemas and DSL syntax of one layer
pnpm --filter @sw-char/data check-layer           # the whole ruleset, with ids resolved
npx prettier --write packages/data/layers         # formatting (CI checks it)
```

## Archetypes for the random generator

`archetypes/*.yaml` says what a random character of some kind tends to be. The files are not part of
the compiled ruleset: the web server bundles them, and Section 24's never reach a player's browser.
The schema is `packages/engine/src/archetype.ts`.

- `pools` hold weights that several archetypes share. An archetype's own weight wins over a pool's,
  and `0` takes something out. Weights are relative within their list.
- `people` are built from creation, one Advance at a time. `profiles` start from a bestiary profile
  (`packages/engine/fixtures/bestiary`) and add Advances to it; mark them `gm: true`.
- `train` is bought before any other skill, `minimum` before any other attribute, and whatever a
  `loadouts` entry names as a specialization is always learned.
- `apart` lists things one person should not have together.
- Leave out whatever needs the GM's agreement. The generator passes over anything that draws an
  error, a warning or an approval, so such an entry would only never come up.

Changing a weight, a list or their order changes what existing seeds make. Characters already saved
are not affected. After a change run `pnpm --filter @sw-char/engine test`, which makes 1,000 of every
archetype at every Rank.
