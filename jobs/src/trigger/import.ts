import { task } from "@trigger.dev/sdk";
import neo4j from "neo4j-driver";
import { gunzipSync } from "node:zlib";
import { parse } from "csv-parse/sync";

const BASE = "https://pub-e682421888d945d684bcae8890b0ec20.r2.dev/data";
const TOP_LEAGUES = new Set(["GB1", "ES1", "IT1", "L1", "FR1", "PO1"]);

type Row = Record<string, string>;

async function fetchCsv(name: string): Promise<Row[]> {
  const res = await fetch(`${BASE}/${name}.csv.gz`);
  if (!res.ok) throw new Error(`failed to fetch ${name}: ${res.status}`);
  const gz = Buffer.from(await res.arrayBuffer());
  return parse(gunzipSync(gz), { columns: true });
}

export const importPlayers = task({
  id: "import-players",
  maxDuration: 600,
  run: async () => {
    const players = (await fetchCsv("players")).filter(
      (p) =>
        TOP_LEAGUES.has(p.current_club_domestic_competition_id) &&
        p.sub_position
    );
    const playerIds = new Set(players.map((p) => p.player_id));

    const transfers = (await fetchCsv("transfers"))
      .filter((t) => playerIds.has(t.player_id))
      .sort((a, b) => a.transfer_date.localeCompare(b.transfer_date));

    // Rebuild club spells: each transfer opens a spell that closes at the
    // player's next transfer (or "today" if it's their current club).
    const spellsByPlayer: Record<string, Row[]> = {};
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

    const driver = neo4j.driver(
      process.env.NEO4J_URI!,
      neo4j.auth.basic(process.env.NEO4J_USER!, process.env.NEO4J_PASSWORD!)
    );
    const session = driver.session();
    try {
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
        { rows: players }
      );

      await session.run(
        `
        UNWIND $rows AS r
        MATCH (p:Player {id: r.pid})
        MERGE (c:Club {id: r.club})
        SET c.name = coalesce(c.name, r.clubName)
        MERGE (p)-[:PLAYED_FOR {from: date(r.from), to: date(r.to)}]->(c)
        `,
        { rows: spells }
      );

      // Idempotent: safe to re-run after every import.
      await session.run(
        `
        MATCH (a:Player)-[r1:PLAYED_FOR]->(c:Club)<-[r2:PLAYED_FOR]-(b:Player)
        WHERE a.id < b.id AND r1.from <= r2.to AND r2.from <= r1.to
        MERGE (a)-[:TEAMMATE {club: c.name}]-(b)
        `
      );
    } finally {
      await session.close();
      await driver.close();
    }

    return { players: players.length, spells: spells.length };
  },
});
