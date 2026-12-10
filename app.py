import os

import requests
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory
from neo4j import GraphDatabase

load_dotenv()

DIST = os.path.join(os.path.dirname(__file__), "web/dist/web/browser")

app = Flask(__name__, static_folder=DIST, static_url_path="")

driver = GraphDatabase.driver(
    os.environ["NEO4J_URI"],
    auth=(os.environ["NEO4J_USER"], os.environ["NEO4J_PASSWORD"]),
)


def q(cypher, **params):
    records, _, _ = driver.execute_query(cypher, params)
    return [r.data() for r in records]


@app.get("/api/stats")
def stats():
    rows = q(
        """
        MATCH (p:Player) WITH count(p) AS players
        MATCH (c:Club)<-[:CURRENT_CLUB]-() WITH players, count(DISTINCT c) AS clubs
        MATCH ()-[t:TEAMMATE]-() WITH players, clubs, count(t) / 2 AS teammateLinks
        MATCH (pos:Position)
        RETURN players, clubs, teammateLinks, count(DISTINCT pos) AS positions
        """
    )
    return jsonify(rows[0] if rows else {"players": 0, "clubs": 0, "teammateLinks": 0, "positions": 0})


@app.get("/api/clubs")
def clubs():
    return jsonify(
        q(
            """
            MATCH (c:Club)<-[:CURRENT_CLUB]-()
            RETURN DISTINCT c.id AS id, c.name AS name, c.league AS league
            ORDER BY name
            """
        )
    )


@app.get("/api/clubs/<cid>/players")
def club_players(cid):
    return jsonify(
        q(
            """
            MATCH (p:Player)-[:CURRENT_CLUB]->(:Club {id: $cid})
            OPTIONAL MATCH (p)-[:PLAYS_AS]->(pos)
            RETURN p.id AS id, p.name AS name, pos.name AS position, p.age AS age, p.foot AS foot
            ORDER BY name
            """,
            cid=cid,
        )
    )


REPLACEMENTS_QUERY = """
MATCH (out:Player {id: $id})-[:PLAYS_AS]->(pos:Position),
      (out)-[:CURRENT_CLUB]->(club:Club)
MATCH (cand:Player)-[:PLAYS_AS]->(cpos:Position)
WHERE cand <> out
  AND NOT (cand)-[:CURRENT_CLUB]->(club)
  AND coalesce(cand.value, 0) <= $budget
  AND (cpos = pos OR (cpos)-[:CAN_COVER]-(pos))
OPTIONAL MATCH (cpos)-[cc:CAN_COVER]-(pos)
WITH out, pos, club, cand, cpos, CASE WHEN cpos = pos THEN 1.0 ELSE cc.weight END AS fit
OPTIONAL MATCH (cand)-[t:TEAMMATE]-(m:Player)-[:CURRENT_CLUB]->(club)
WITH out, pos, cand, cpos, fit,
     [x IN collect(DISTINCT {mate: m.name, at: t.club}) WHERE x.mate IS NOT NULL] AS links
RETURN cand.id AS id, cand.name AS name, cpos.name AS position, cand.age AS age,
       cand.value AS value, cand.foot AS foot, links,
       (cpos = pos) AS exactPosition,
       fit AS coverFit,
       (cand.foot IS NOT NULL AND cand.foot = out.foot) AS sameFoot,
       (cand.age - out.age) AS ageDiff,
       fit * 5 AS positionScore,
       size(links) * 3 AS chemistryScore,
       CASE WHEN abs(cand.age - out.age) <= 3 THEN 2 ELSE 0 END AS ageScore,
       CASE WHEN cand.foot = out.foot THEN 1 ELSE 0 END AS footScore,
       fit * 5 + size(links) * 3
       + CASE WHEN abs(cand.age - out.age) <= 3 THEN 2 ELSE 0 END
       + CASE WHEN cand.foot = out.foot THEN 1 ELSE 0 END AS score
ORDER BY score DESC
LIMIT 10
"""


@app.get("/api/replacements")
def replacements():
    return jsonify(
        q(
            REPLACEMENTS_QUERY,
            id=request.args["id"],
            budget=int(request.args.get("budget", 10**10)),
        )
    )


@app.post("/api/import")
def run_import():
    r = requests.post(
        "https://api.trigger.dev/api/v1/tasks/import-players/trigger",
        headers={"Authorization": f"Bearer {os.environ['TRIGGER_SECRET_KEY']}"},
        json={"payload": {}},
    )
    return r.json(), r.status_code


# Serve the built Angular app, falling back to index.html for client-side routes.
@app.get("/")
@app.get("/<path:path>")
def spa(path="index.html"):
    full = os.path.join(DIST, path)
    return send_from_directory(DIST, path if os.path.isfile(full) else "index.html")


if __name__ == "__main__":
    app.run(port=8000, debug=True)
