"""Tests for Relate planner-level read-only safety gating (conn.classify)."""

from __future__ import annotations

import pytest

from opsvault.db import OpsGraphDB, ReadOnlyBoundaryError


@pytest.fixture()
def readonly_db() -> OpsGraphDB:
    return OpsGraphDB("data/opsvault.rl", read_only=True)


def test_allows_readonly_match_and_search(readonly_db: OpsGraphDB) -> None:
    with readonly_db as db:
        assert db.classify_query("MATCH (s:Service) RETURN count(s) AS c") == "r"
        res = db.query_readonly("MATCH (s:Service) RETURN count(s) AS c")
        assert res.rows[0]["c"] == 36

        fts = db.query_readonly(
            "MATCH (r:Runbook) SEARCH r IN (FULLTEXT INDEX runbook_fts FOR 'pg_stat_activity' LIMIT 2) "
            "SCORE AS s RETURN r.name, s"
        )
        assert len(fts.rows) >= 1


@pytest.mark.parametrize(
    "mutating_cypher",
    [
        "CREATE (:Service {name: 'rogue'})",
        "MATCH (n:Service {name: 'edge-envoy'}) SET n.tier = 'compromised'",
        "MATCH (n:Alert) DETACH DELETE n",
        "MERGE (:ConfigVar {name: 'ROGUE_VAR'})",
        "PROFILE CREATE (:Service {name: 'sneaky-profile-write'})",
    ],
)
def test_blocks_all_write_and_profile_write_queries(
    readonly_db: OpsGraphDB, mutating_cypher: str
) -> None:
    with readonly_db as db:
        qtype = db.classify_query(mutating_cypher)
        assert qtype != "r"
        with pytest.raises(ReadOnlyBoundaryError):
            db.query_readonly(mutating_cypher)
