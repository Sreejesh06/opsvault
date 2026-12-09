"""Tests for pre-deploy counterfactual blast-radius and outage deja-vu engine."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from click.testing import CliRunner

from opsvault.cli import main as cli_main
from opsvault.db import OpsGraphDB
from opsvault.drift import audit_runbook_drift
from opsvault.mcp_server import preflight_deploy_impact
from opsvault.preflight import parse_unified_diff_for_preflight, preflight_change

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


def test_preflight_patch_pr_1842_jwks_rename(tmp_path: Path) -> None:
    db_path = _copy_store(tmp_path)
    patch_text = Path("examples/patches/pr_1842_jwks_rename.patch").read_text(encoding="utf-8")

    with OpsGraphDB(db_path, read_only=False) as rw_db:
        parsed = parse_unified_diff_for_preflight(rw_db, patch_text)
        assert parsed["service"] == "jwks-rotator"
        assert parsed["resolved_from"] == "runbook_config_var"
        assert parsed["rename_vars"] == [("AUTH_KEYSET_REFRESH_SEC", "OIDC_RING_TTL_MS")]
        assert parsed["delete_paths"] == []

        res = preflight_change(rw_db, patch_text=patch_text)

    assert res["service"] == "jwks-rotator"
    assert res["verdict"] == "BLOCK_DRIFT_AND_HIGH_BLAST"
    assert res["rolled_back"] is True
    assert res["synthetic_commit_cleaned"] is True
    assert res["diff_resolution"]["resolved_from"] == "runbook_config_var"
    assert any(f["runbook"] == "rb-jwks-rotation-cache-v2" for f in res["newly_broken_runbooks"])


def test_preflight_patch_pr_1849_valkey_delete_resolves_service_without_name(tmp_path: Path) -> None:
    db_path = _copy_store(tmp_path)
    patch_text = Path("examples/patches/pr_1849_valkey_delete.patch").read_text(encoding="utf-8")
    assert "session-redis" not in patch_text

    with OpsGraphDB(db_path, read_only=False) as rw_db:
        parsed = parse_unified_diff_for_preflight(rw_db, patch_text)
        assert parsed["service"] == "session-redis"
        assert parsed["resolved_from"] == "runbook_code_path"
        assert parsed["delete_paths"] == ["src/cache/valkey_glide.ts"]

        res = preflight_change(rw_db, patch_text=patch_text)

    assert res["service"] == "session-redis"
    assert res["verdict"] == "BLOCK_DRIFT_AND_HIGH_BLAST"
    assert res["blast_radius"]["downstream_count"] == 17
    assert len(res["blast_radius"]["edge_exposed"]) == 3
    assert any(f["runbook"] == "rb-redis-cluster-timeout-v2" for f in res["newly_broken_runbooks"])
    assert res["rolled_back"] is True
    assert res["synthetic_commit_cleaned"] is True


def test_preflight_multi_rename_and_delete_paths_and_rename_headers(tmp_path: Path) -> None:
    db_path = _copy_store(tmp_path)
    synthetic_patch = "\n".join([
        "diff --git a/src/auth/oidc_keyset_ring.go b/src/auth/oidc_keyset_v3.go",
        "similarity index 90%",
        "rename from src/auth/oidc_keyset_ring.go",
        "rename to src/auth/oidc_keyset_v3.go",
        "--- a/src/auth/oidc_keyset_ring.go",
        "+++ b/src/auth/oidc_keyset_v3.go",
        "@@ -1,4 +1,4 @@",
        "-PORT=8080",
        "+PORT=8081",
        "-AUTH_KEYSET_REFRESH_SEC=300",
        "+OIDC_RING_TTL_MS=300000",
    ])
    with OpsGraphDB(db_path, read_only=False) as rw_db:
        parsed = parse_unified_diff_for_preflight(rw_db, synthetic_patch)
        assert parsed["rename_vars"] == [("AUTH_KEYSET_REFRESH_SEC", "OIDC_RING_TTL_MS")]
        assert parsed["delete_paths"] == ["src/auth/oidc_keyset_ring.go"]
        assert parsed["renamed_paths"] == [("src/auth/oidc_keyset_ring.go", "src/auth/oidc_keyset_v3.go")]

        res = preflight_change(
            rw_db,
            service="jwks-rotator",
            rename_vars=[("AUTH_KEYSET_REFRESH_SEC", "OIDC_RING_TTL_MS")],
            delete_paths=["src/auth/oidc_keyset_ring.go"],
        )

    broken_kinds = {(f["runbook"], f["drift_kind"]) for f in res["newly_broken_runbooks"]}
    assert ("rb-jwks-rotation-cache-v2", "BROKEN_CONFIG_VAR") in broken_kinds
    assert ("rb-jwks-rotation-cache-v2", "BROKEN_CODE_PATH") in broken_kinds
    assert res["rolled_back"] is True
    assert res["synthetic_commit_cleaned"] is True


def test_mcp_preflight_deploy_impact_accepts_patch_text_without_service(tmp_path: Path) -> None:
    db_path = _copy_store(tmp_path)
    patch_text = Path("examples/patches/pr_1849_valkey_delete.patch").read_text(encoding="utf-8")
    payload = json.loads(
        preflight_deploy_impact(
            patch_text=patch_text,
            database=str(db_path),
        )
    )
    assert payload["service"] == "session-redis"
    assert payload["verdict"] == "BLOCK_DRIFT_AND_HIGH_BLAST"
    assert payload["rolled_back"] is True


def test_cli_preflight_patch_ci_and_git_diff(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db_path = _copy_store(tmp_path)
    runner = CliRunner()

    # Missing both --service and --patch/--git-diff fails cleanly
    missing = runner.invoke(cli_main, ["-d", str(db_path), "preflight"])
    assert missing.exit_code == 2
    assert "Specify --service, --patch" in missing.output

    # --patch without --service works in JSON mode
    json_res = runner.invoke(
        cli_main,
        ["-d", str(db_path), "preflight", "--patch", "examples/patches/pr_1849_valkey_delete.patch", "--json"],
    )
    assert json_res.exit_code == 0, json_res.output
    parsed_json = json.loads(json_res.output)
    assert parsed_json["service"] == "session-redis"
    assert parsed_json["verdict"] == "BLOCK_DRIFT_AND_HIGH_BLAST"

    # --ci emits ::error annotations and exits 1 on BLOCK
    ci_res = runner.invoke(
        cli_main,
        ["-d", str(db_path), "preflight", "--patch", "examples/patches/pr_1849_valkey_delete.patch", "--ci"],
    )
    assert ci_res.exit_code == 1
    assert "::error file=vault/Runbook/rb-redis-cluster-timeout-v2.md" in ci_res.output

    # SAFE_TO_DEPLOY exits 0 under --ci
    safe_ci = runner.invoke(
        cli_main,
        ["-d", str(db_path), "preflight", "--service", "edge-envoy", "--ci"],
    )
    assert safe_ci.exit_code == 0

    # --git-diff invokes git diff and feeds unified diff into preflight
    patch_text = Path("examples/patches/pr_1842_jwks_rename.patch").read_text(encoding="utf-8")

    def fake_run(cmd, **_kwargs):
        assert cmd[:2] == ["git", "diff"]
        return subprocess.CompletedProcess(cmd, 0, stdout=patch_text, stderr="")

    monkeypatch.setattr("opsvault.cli.subprocess.run", fake_run)
    gd_res = runner.invoke(
        cli_main,
        ["-d", str(db_path), "preflight", "--git-diff", "--json"],
    )
    assert gd_res.exit_code == 0, gd_res.output
    assert json.loads(gd_res.output)["service"] == "jwks-rotator"
