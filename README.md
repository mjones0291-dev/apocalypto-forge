# Apocalypto Character Forge

A private web app for building SWADE player characters, NPCs and monsters for the
**Apocalypto 2026** campaign, under the Apocalypto 2026 Rules Reference v2.0 and the books it
cites. For the GM and invited players only.

## Layout

| Path | What it is |
|---|---|
| `apps/web` | SvelteKit 3 app (adapter-node): pages, API, auth, SQLite |
| `packages/engine` | Pure TypeScript rules engine (validation, derived stats, generation) |
| `packages/data` | Rules data schemas and rulesets (layers: SWADE, Deadlands, companions, house rules) |
| `tools/extract` | Local scripts that turn book text and the reference's Markdown into draft data |
| `roll20` | Roll20 Mod script for importing characters |
| `tests/fixtures` | Golden test characters (the veterans) |

Book text and PDFs never enter this repository. Rules data holds mechanics, a one-line summary
in our own words and a page citation.

## Develop

```sh
pnpm install
cp apps/web/.env.example apps/web/.env   # set GM_BOOTSTRAP_PASSWORD
pnpm dev                                 # http://localhost:5173
pnpm check                               # lint, typecheck, tests
```

On first start the app creates the GM account from `GM_BOOTSTRAP_USERNAME` and
`GM_BOOTSTRAP_PASSWORD` (only if no GM exists yet). The GM invites players from **Players**:
each invitation is a one-time link that expires after seven days.

SQLite uses Node's built-in `node:sqlite`, so there is no native build step. The database is
`$DATA_DIR/forge.db` (default `apps/web/data/`).

## Roll20

`roll20/apoc-import.js` is a Roll20 Mod script for games on the "Official Savage Worlds" sheet.
The GM's **Roll20** page in the app has the script and the steps. The mapping to the sheet's fields
is `packages/engine/src/roll20.ts`; its tests check every field name against
`packages/engine/fixtures/roll20-fields.json`, a list read from the sheet's public source
(v1.00.33). If Roll20 changes the sheet, refresh that list first.

## Deploy to fly.io

One-time setup (pick your own app name and update `app` and `ORIGIN` in `fly.toml`):

```sh
fly launch --no-deploy --copy-config
fly volumes create forge_data --size 1 --region iad
fly secrets set GM_BOOTSTRAP_USERNAME=gm GM_BOOTSTRAP_PASSWORD='...'
fly deploy
```

The bootstrap secret is read only while no GM account exists.
For automatic deploys from GitHub, add a `FLY_API_TOKEN` repository secret
(`fly tokens create deploy`); CI deploys `main` after lint, typecheck, tests and build pass.

Backups: `fly volumes snapshots list forge_data` (fly takes daily snapshots). Litestream to
Tigris is planned for a later milestone.
