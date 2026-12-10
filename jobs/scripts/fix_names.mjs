import { parse } from "csv-parse/sync";
import { readFileSync } from "node:fs";
import neo4j from "neo4j-driver";

const players = parse(readFileSync("/tmp/players.csv"), { columns: true });
const rows = players
  .filter((p) => p.first_name && p.first_name.trim())
  .map((p) => ({ id: p.player_id, fullName: `${p.first_name} ${p.last_name}`.trim() }));

console.log(`updating ${rows.length} players with a fuller first+last name`);

const driver = neo4j.driver("bolt://localhost:7687", neo4j.auth.basic("neo4j", "footballscout"));
const session = driver.session();
try {
  for (let i = 0; i < rows.length; i += 3000) {
    const batch = rows.slice(i, i + 3000);
    await session.run(
      `UNWIND $rows AS r MATCH (p:Player {id: r.id}) SET p.name = r.fullName`,
      { rows: batch }
    );
    console.log(`  ${Math.min(i + 3000, rows.length)}/${rows.length}`);
  }
} finally {
  await session.close();
  await driver.close();
}
