"""Tests for pre-deploy counterfactual blast-radius and outage deja-vu engine."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from opsvault.db import OpsGraphDB
from opsvault.drift import audit_runbook_drift
from opsvault.mcp_server import preflight_deploy_impact
from opsvault.preflight import preflight_change

SOURCE_DB = Path("data/opsvault.rl")


def _copy_store(tmp_path: Path) -> Path:
    dest = tmp_path / "opsvault.rl"
    shutil.copy2(SOURCE_DB, dest)
    return dest


def test_preflight_jwks_var_rename_detects_drift_blast_and_rolls_back(tmp_path: Path) -> None:
    db_path = _copy_store(tmp_path)

    with OpsGraphDB(db_path, read_only=True) as ro_db:
        baseline_commits = ro_db.query_readonly("MATCH (c:Commit) RETURN count(c) AS cnt").rows[0]["cnt"]
        baseline_drift_count = audit_runbook_drift(ro_db)["drifted_runbook_count"]

    with OpsGraphDB(db_path, read_only=False) as rw_db:
        res = preflight_change(
            rw_db,
            service="jwks-rotator",
            rename_var=("AUTH_KEYSET_REFRESH_SEC", "OIDC_RING_TTL_MS"),
            summary="Rename jwks cache key rotation TTL env var",
        )

    assert res["verdict"] == "BLOCK_DRIFT_AND_HIGH_BLAST"
    assert res["rolled_back"] is True
    assert res["synthetic_commit_cleaned"] is True
    assert res["blast_radius"]["downstream_count"] >= 4
    assert "edge-envoy" in res["blast_radius"]["edge_exposed"]
    assert "experience" in res["blast_radius"]["collateral_teams_woken_without_graph"]

    broken_names = {item["runbook"] for item in res["newly_broken_runbooks"]}
    assert "rb-jwks-rotation-cache-v2" in broken_names
    assert len(res["historical_dejavu"]) >= 1
    assert res["historical_dejavu"][0]["similarity_score"] > 0

    # Verify rollback left the Relate .rl database completely untouched
    with OpsGraphDB(db_path, read_only=True) as verify_db:
        after_commits = verify_db.query_readonly("MATCH (c:Commit) RETURN count(c) AS cnt").rows[0]["cnt"]
        after_drift_count = audit_runbook_drift(verify_db)["drifted_runbook_count"]
        assert after_commits == baseline_commits
        assert after_drift_count == baseline_drift_count


def test_preflight_safe_change_on_leaf_service(tmp_path: Path) -> None:
    db_path = _copy_store(tmp_path)
    with OpsGraphDB(db_path, read_only=False) as rw_db:
        res = preflight_change(
            rw_db,
            service="edge-envoy",
            summary="Adjust minor access log sampling rate",
        )

    assert res["verdict"] == "SAFE_TO_DEPLOY"
    assert res["blast_radius"]["downstream_count"] == 0
    assert res["newly_broken_runbooks"] == []
    assert res["rolled_back"] is True


def test_preflight_unknown_service_raises(tmp_path: Path) -> None:
    db_path = _copy_store(tmp_path)
    with OpsGraphDB(db_path, read_only=False) as rw_db:
        with pytest.raises(ValueError, match="not found"):
            preflight_change(rw_db, service="nonexistent-ghost-service")


def test_mcp_preflight_deploy_impact_tool(tmp_path: Path) -> None:
    db_path = _copy_store(tmp_path)
    payload = json.loads(
        preflight_deploy_impact(
            service="jwks-rotator",
            rename_var="AUTH_KEYSET_REFRESH_SEC=OIDC_RING_TTL_MS",
            summary="JWKS keyset refresh rename",
            database=str(db_path),
        )
    )
    assert payload["verdict"] == "BLOCK_DRIFT_AND_HIGH_BLAST"
    assert payload["rolled_back"] is True
    assert payload["synthetic_commit_cleaned"] is True
