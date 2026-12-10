// Small hand-picked dataset so the app is demoable without running the
// full transfermarkt import. Run after ontology.cypher.

UNWIND [
  {id:'c1', name:'Arsenal', league:'GB1'},
  {id:'c2', name:'Real Madrid', league:'ES1'},
  {id:'c3', name:'Borussia Dortmund', league:'L1'},
  {id:'c4', name:'Bayern Munich', league:'L1'},
  {id:'c5', name:'Manchester United', league:'GB1'},
  {id:'c6', name:'Juventus', league:'IT1'}
] AS row
MERGE (c:Club {id: row.id})
SET c.name = row.name, c.league = row.league;

UNWIND [
  {id:'p1', name:'Bukayo Saka', foot:'left', value:120000000, age:23, position:'Right Winger', club:'c1'},
  {id:'p2', name:'Martin Odegaard', foot:'left', value:90000000, age:26, position:'Attacking Midfield', club:'c1'},
  {id:'p3', name:'Jude Bellingham', foot:'right', value:180000000, age:22, position:'Attacking Midfield', club:'c2'},
  {id:'p4', name:'Vinicius Junior', foot:'right', value:150000000, age:25, position:'Left Winger', club:'c2'},
  {id:'p5', name:'Jamal Musiala', foot:'right', value:110000000, age:22, position:'Attacking Midfield', club:'c4'},
  {id:'p6', name:'Karim Adeyemi', foot:'right', value:45000000, age:23, position:'Right Winger', club:'c3'},
  {id:'p7', name:'Marco Reus', foot:'right', value:8000000, age:36, position:'Attacking Midfield', club:'c3'},
  {id:'p8', name:'Jadon Sancho', foot:'left', value:25000000, age:25, position:'Left Winger', club:'c5'},
  {id:'p9', name:'Marcus Rashford', foot:'right', value:60000000, age:27, position:'Left Winger', club:'c5'},
  {id:'p10', name:'Federico Chiesa', foot:'right', value:35000000, age:27, position:'Right Winger', club:'c6'},
  {id:'p11', name:'Dusan Vlahovic', foot:'right', value:65000000, age:24, position:'Centre-Forward', club:'c6'},
  {id:'p12', name:'Gabriel Martinelli', foot:'left', value:70000000, age:23, position:'Left Winger', club:'c1'}
] AS row
MERGE (p:Player {id: row.id})
SET p.name = row.name, p.foot = row.foot, p.value = row.value, p.age = row.age
MERGE (cl:Club {id: row.club})
MERGE (p)-[:CURRENT_CLUB]->(cl)
WITH p, row
MATCH (pos:Position {name: row.position})
MERGE (p)-[:PLAYS_AS]->(pos);

// past club spells so TEAMMATE links exist
UNWIND [
  {pid:'p6', club:'c3', from:'2022-01-01', to:'2100-01-01'},
  {pid:'p7', club:'c3', from:'2019-01-01', to:'2100-01-01'},
  {pid:'p8', club:'c3', from:'2017-01-01', to:'2021-07-01'}, // Sancho @ Dortmund, overlapped with Reus
  {pid:'p9', club:'c5', from:'2016-01-01', to:'2100-01-01'},
  {pid:'p8', club:'c5', from:'2021-07-01', to:'2100-01-01'}  // Sancho @ Man Utd, overlaps Rashford
] AS row
MATCH (p:Player {id: row.pid})
MATCH (c:Club {id: row.club})
MERGE (p)-[:PLAYED_FOR {from: date(row.from), to: date(row.to)}]->(c);

// derive TEAMMATE edges (same as ontology.cypher, safe to re-run)
MATCH (a:Player)-[r1:PLAYED_FOR]->(c:Club)<-[r2:PLAYED_FOR]-(b:Player)
WHERE a.id < b.id AND r1.from <= r2.to AND r2.from <= r1.to
MERGE (a)-[:TEAMMATE {club: c.name}]-(b);
