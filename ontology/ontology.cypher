// Run this once against the Neo4j instance before the first import.

// --- schema constraints ---
CREATE CONSTRAINT IF NOT EXISTS FOR (p:Player) REQUIRE p.id IS UNIQUE;
CREATE CONSTRAINT IF NOT EXISTS FOR (c:Club) REQUIRE c.id IS UNIQUE;
CREATE CONSTRAINT IF NOT EXISTS FOR (p:Position) REQUIRE p.name IS UNIQUE;
CREATE CONSTRAINT IF NOT EXISTS FOR (g:PositionGroup) REQUIRE g.name IS UNIQUE;

// --- position hierarchy ---
UNWIND [
 ['Goalkeeper','Goalkeeper'],
 ['Centre-Back','Defender'],['Left-Back','Defender'],['Right-Back','Defender'],
 ['Defensive Midfield','Midfield'],['Central Midfield','Midfield'],
 ['Attacking Midfield','Midfield'],['Left Midfield','Midfield'],['Right Midfield','Midfield'],
 ['Left Winger','Attack'],['Right Winger','Attack'],
 ['Centre-Forward','Attack'],['Second Striker','Attack']
] AS row
MERGE (p:Position {name: row[0]})
MERGE (g:PositionGroup {name: row[1]})
MERGE (p)-[:IN_GROUP]->(g);

// --- who can cover whom, and how well (weight 0..1) ---
UNWIND [
 ['Left Winger','Right Winger',0.8],['Centre-Forward','Second Striker',0.8],
 ['Attacking Midfield','Second Striker',0.6],['Central Midfield','Defensive Midfield',0.7],
 ['Central Midfield','Attacking Midfield',0.7],['Left-Back','Left Midfield',0.5],
 ['Right-Back','Right Midfield',0.5],['Defensive Midfield','Centre-Back',0.4]
] AS row
MATCH (a:Position {name: row[0]}), (b:Position {name: row[1]})
MERGE (a)-[:CAN_COVER {weight: row[2]}]-(b);

// --- derive TEAMMATE edges from overlapping club spells ---
// Run again after every import; MERGE makes it idempotent.
MATCH (a:Player)-[r1:PLAYED_FOR]->(c:Club)<-[r2:PLAYED_FOR]-(b:Player)
WHERE a.id < b.id AND r1.from <= r2.to AND r2.from <= r1.to
MERGE (a)-[:TEAMMATE {club: c.name}]-(b);
