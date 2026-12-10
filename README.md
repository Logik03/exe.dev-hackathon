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
requirements.txt
.env.example            copy to .env and fill in
ontology/
  ontology.cypher       constraints, position hierarchy, CAN_COVER weights
  seed.cypher           ~12 hand-picked players/clubs for an instant demo
jobs/                   trigger.dev project (TypeScript)
  src/trigger/import.ts import-players task: pulls transfermarkt CSVs,
                         writes Player/Club/PLAYED_FOR, derives TEAMMATE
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
(`players.csv`, `transfers.csv`), filtered to the top 5 leagues
(GB1, ES1, IT1, L1, FR1) to keep the dataset small.

## Setup

1. **Neo4j (local, Community Edition via Docker)**
   ```bash
   docker run -d \
     --name football-scout-neo4j \
     -p 7474:7474 -p 7687:7687 \
     -e NEO4J_AUTH=neo4j/footballscout \
     -v football-scout_neo4j_data:/data \
     neo4j:5.26-community
   ```
   Browser console at http://localhost:7474, Bolt at `bolt://localhost:7687`.
   (If you already run Neo4j Desktop/another instance locally instead of
   Docker, just point `.env` at its bolt URI/credentials.)

2. **trigger.dev** — create a project, grab a "Trigger only" API key, and
   fill in `jobs/trigger.config.ts`'s `project` field with your project ref.
   This step is only needed for the scheduled/triggered import; skip it to
   start with the seed data below.

3. Copy env files (defaults already point at the local container):
   ```bash
   cp .env.example .env
   cp jobs/.env.example jobs/.env
   ```
   Add `TRIGGER_SECRET_KEY` to `.env` (root) once you have it.

4. Install dependencies:
   ```bash
   python3 -m venv .venv && source .venv/bin/activate
   pip install -r requirements.txt
   cd jobs && npm install && cd ..
   cd web && npm install && cd ..
   ```

5. Load the ontology, then either the seed data (instant demo) or the full
   trigger.dev import (real dataset):
   ```bash
   docker cp ontology/ontology.cypher football-scout-neo4j:/tmp/ontology.cypher
   docker exec football-scout-neo4j cypher-shell -u neo4j -p footballscout -f /tmp/ontology.cypher

   # instant demo data (12 players across 6 clubs, real teammate history)
   docker cp ontology/seed.cypher football-scout-neo4j:/tmp/seed.cypher
   docker exec football-scout-neo4j cypher-shell -u neo4j -p footballscout -f /tmp/seed.cypher
   ```

## Run locally

```bash
# terminal 1: Flask API
source .venv/bin/activate && python app.py

# terminal 2: Angular dev server (proxies /api to Flask)
cd web && npx ng serve --proxy-config proxy.conf.json
```

Open http://localhost:4200. Try club "Arsenal", outgoing player
"Bukayo Saka", budget 80000000 — it ranks Karim Adeyemi and Jadon Sancho
highest on position fit and age, and surfaces Sancho's/Reus's/Rashford's
shared history via the derived `TEAMMATE` edges.

To run the real import instead of the seed data:
```bash
cd jobs && npm run dev   # trigger.dev dev runner
# then trigger "import-players" from the dashboard Test tab, or:
curl -X POST http://localhost:8000/api/import
```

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
