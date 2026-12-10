# Football Scout — Replacement Finder

Pick a club and an outgoing player, set a budget, and get a ranked list of
replacements. Ranking combines position fit (via an ontology of position
coverage), squad chemistry (shared past clubs, derived as graph edges),
age fit, and foot preference — all computed in Neo4j.

One repo, one process, one URL: Flask serves both the `/api/*` endpoints
and the built Angular app, so there's no CORS and nothing extra to deploy.

## Structure

```
app.py                  Flask: API + serves the Angular build
docker-compose.yml      neo4j + ontology seed + backend + frontend, one command
requirements.txt
.env.example            copy to .env and fill in
ontology/
  ontology.cypher       constraints, position hierarchy, CAN_COVER weights
  seed.cypher           ~12 hand-picked players/clubs for an instant demo
                         (not loaded automatically — see below)
jobs/                   trigger.dev project (TypeScript)
  src/trigger/import.ts import-players task: pulls transfermarkt CSVs,
                         writes Player/Club/PLAYED_FOR, derives TEAMMATE.
                         Requires a trigger.dev project + interactive
                         `npx trigger.dev dev` login to actually execute.
  scripts/run-import-standalone.mjs
                         Same import logic, runnable directly with `node`
                         (no trigger.dev login needed) — the path actually
                         used to load real data during this build.
web/                    Angular app (club -> player -> budget -> results)
```

## Data model

```
(:Player {id, name, age, foot, value})
(:Player)-[:PLAYS_AS]->(:Position)-[:IN_GROUP]->(:PositionGroup)
(:Position)-[:CAN_COVER {weight}]-(:Position)
(:Player)-[:PLAYED_FOR {from, to}]->(:Club {name, league})
(:Player)-[:CURRENT_CLUB]->(:Club)
(:Player)-[:TEAMMATE {club}]-(:Player)        // derived from overlapping spells
```

Data source: [transfermarkt-datasets](https://github.com/dcaribou/transfermarkt-datasets)
(`players.csv`, `transfers.csv`), filtered to the top 6 leagues
(GB1, ES1, IT1, L1, FR1, PO1) — about 14k players, 210 clubs.

## Quickest path: docker compose

```bash
docker compose up -d --build
```

Brings up Neo4j, loads the ontology, builds and starts the Flask backend
and the Angular dev server (with live-reload via a bind mount). Open
http://localhost:4200 — this starts with an **empty** player/club graph
(only the ontology), see below to load data.

## Loading data

Two options, same Neo4j instance (`bolt://localhost:7687`, `neo4j` /
`footballscout` if using docker compose):

**Real data (recommended)** — pulls real players/transfers for the 6
leagues above and derives real `TEAMMATE` chemistry from actual transfer
history:
```bash
cd jobs && npm install
node scripts/run-import-standalone.mjs
```
Takes a few minutes (downloads ~40MB of CSVs the first time, caches them
in `/tmp`). Wipes existing `Player`/`Club` nodes first, keeps the ontology.

**Fake seed (instant, for quick UI iteration)** — 12 hand-picked players,
not loaded automatically:
```bash
docker cp ontology/seed.cypher <neo4j-container>:/tmp/seed.cypher
docker exec <neo4j-container> cypher-shell -u neo4j -p footballscout -f /tmp/seed.cypher
```

### The trigger.dev path (not yet wired up live)

`jobs/src/trigger/import.ts` has the same import logic structured as a
trigger.dev task — this is what should run in the final submission (it's
a required tool per the brief). To actually execute it:
1. Create a trigger.dev project, put its ref in `jobs/trigger.config.ts`
   and a secret key in `jobs/.env` / `.env` (`TRIGGER_SECRET_KEY`).
2. `cd jobs && npx trigger.dev@latest dev` — this needs an **interactive
   browser login** the first time (prints a one-time URL), then stays
   running to execute triggered tasks locally.
3. `curl -X POST http://localhost:8000/api/import` (or the dashboard's
   Test tab) actually runs it.

The standalone script above is the same logic without that login step —
useful for development, but the trigger.dev path is what the brief asks
for and should be demoed if time allows.

## Run locally without docker

```bash
# terminal 1: Flask API
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python app.py

# terminal 2: Angular dev server (proxies /api to Flask)
cd web && npm install && npx ng serve --proxy-config proxy.conf.json
```

Open http://localhost:4200. Try club "Arsenal", outgoing player
"Bukayo Saka", budget 100000000 — results are ranked with a visible score
breakdown (position fit / chemistry / age / foot) and a "why this match"
explanation pulled straight from the graph.

## Deploy to exe.dev

```bash
ssh exe.dev new                 # prints <vm-name>
ssh <vm-name>.exe.xyz

git clone <your repo> && cd <repo>
pip install -r requirements.txt --break-system-packages
cd web && npm install && npx ng build && cd ..

gunicorn -b 0.0.0.0:8000 app:app &
```

exe.dev forwards HTTP on port 8000 to `https://<vm-name>.exe.xyz`. Switch
the VM to public access before the demo.

If the Angular build output path differs from `web/dist/web/browser`,
update `DIST` in `app.py` to match.
