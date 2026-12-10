// Standalone runner for the same import logic as src/trigger/import.ts,
// callable directly with `node` (no trigger.dev orchestration required).
// Reuses already-downloaded CSVs in /tmp if present, otherwise fetches fresh.
import neo4j from "neo4j-driver";
import { parse } from "csv-parse/sync";
import { readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const BASE = "https://pub-e682421888d945d684bcae8890b0ec20.r2.dev/data";
const TOP_LEAGUES = new Set(["GB1", "ES1", "IT1", "L1", "FR1", "PO1"]);

async function loadCsv(name, localPath) {
  if (existsSync(localPath)) {
    console.log(`using cached ${localPath}`);
    return parse(readFileSync(localPath), { columns: true });
  }
  console.log(`fetching ${name} from ${BASE}`);
  const res = await fetch(`${BASE}/${name}.csv.gz`);
  if (!res.ok) throw new Error(`failed to fetch ${name}: ${res.status}`);
  const gz = Buffer.from(await res.arrayBuffer());
  return parse(gunzipSync(gz), { columns: true });
}

const players = (await loadCsv("players", "/tmp/players.csv")).filter(
  (p) => TOP_LEAGUES.has(p.current_club_domestic_competition_id) && p.sub_position
);
console.log(`players in top 6 leagues: ${players.length}`);

const playerIds = new Set(players.map((p) => p.player_id));

const transfers = (await loadCsv("transfers", "/tmp/transfers.csv"))
  .filter((t) => playerIds.has(t.player_id))
  .sort((a, b) => a.transfer_date.localeCompare(b.transfer_date));
console.log(`relevant transfers: ${transfers.length}`);

const spellsByPlayer = {};
for (const t of transfers) {
  (spellsByPlayer[t.player_id] ??= []).push(t);
}
const spells = Object.entries(spellsByPlayer).flatMap(([pid, ts]) =>
  ts.map((t, i) => ({
    pid,
    club: t.to_club_id,
    clubName: t.to_club_name,
    from: t.transfer_date,
    to: ts[i + 1]?.transfer_date ?? "2100-01-01",
  }))
);
console.log(`club spells reconstructed: ${spells.length}`);

const driver = neo4j.driver(
  "bolt://localhost:7687",
  neo4j.auth.basic("neo4j", "footballscout")
);
const session = driver.session();

try {
  console.log("wiping existing Player/Club nodes (keeping ontology)...");
  await session.run("MATCH (p:Player) DETACH DELETE p");
  await session.run("MATCH (c:Club) DETACH DELETE c");

  console.log("writing players...");
  for (let i = 0; i < players.length; i += 2000) {
    const batch = players.slice(i, i + 2000);
    await session.run(
      `
      UNWIND $rows AS r
      MERGE (p:Player {id: r.player_id})
      SET p.name = r.name,
          p.foot = r.foot,
          p.value = toInteger(r.market_value_in_eur),
          p.age = CASE WHEN r.date_of_birth IS NOT NULL AND r.date_of_birth <> ''
                       THEN duration.between(date(substring(r.date_of_birth, 0, 10)), date()).years
                       ELSE null END
      MERGE (c:Club {id: r.current_club_id})
      SET c.name = r.current_club_name,
          c.league = r.current_club_domestic_competition_id
      MERGE (p)-[:CURRENT_CLUB]->(c)
      WITH p, r
      MATCH (pos:Position {name: r.sub_position})
      MERGE (p)-[:PLAYS_AS]->(pos)
      `,
      { rows: batch }
    );
    console.log(`  players ${Math.min(i + 2000, players.length)}/${players.length}`);
  }

  console.log("writing club spells...");
  for (let i = 0; i < spells.length; i += 5000) {
    const batch = spells.slice(i, i + 5000);
    await session.run(
      `
      UNWIND $rows AS r
      MATCH (p:Player {id: r.pid})
      MERGE (c:Club {id: r.club})
      SET c.name = coalesce(c.name, r.clubName)
      MERGE (p)-[:PLAYED_FOR {from: date(r.from), to: date(r.to)}]->(c)
      `,
      { rows: batch }
    );
    console.log(`  spells ${Math.min(i + 5000, spells.length)}/${spells.length}`);
  }

  console.log("deriving TEAMMATE edges (this can take a minute)...");
  await session.run(
    `
    MATCH (a:Player)-[r1:PLAYED_FOR]->(c:Club)<-[r2:PLAYED_FOR]-(b:Player)
    WHERE a.id < b.id AND r1.from <= r2.to AND r2.from <= r1.to
    MERGE (a)-[:TEAMMATE {club: c.name}]-(b)
    `
  );

  const [summary] = (
    await session.run(
      `
      MATCH (p:Player) WITH count(p) AS players
      MATCH (c:Club)<-[:CURRENT_CLUB]-() WITH players, count(DISTINCT c) AS clubs
      MATCH ()-[t:TEAMMATE]-() WITH players, clubs, count(t)/2 AS teammateLinks
      RETURN players, clubs, teammateLinks
      `
    )
  ).records.map((r) => r.toObject());
  console.log("done:", summary);
} finally {
  await session.close();
  await driver.close();
}
