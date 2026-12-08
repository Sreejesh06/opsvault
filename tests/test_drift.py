"""Tests for direct and multi-hop transitive runbook drift auditing."""

from __future__ import annotations

from opsvault.db import OpsGraphDB
from opsvault.drift import audit_runbook_drift, format_github_actions_annotations


def test_detects_16_drifted_runbooks_with_commit_lineage() -> None:
    with OpsGraphDB("data/opsvault.rl", read_only=True) as db:
        report = audit_runbook_drift(db)

    assert report["total_runbooks"] == 72
    assert report["drifted_runbook_count"] == 16
    assert "rb-pgbouncer-pool-saturation-legacy" in report["drifted_runbooks"]

    kinds = {f["drift_kind"] for f in report["findings"]}
    assert "BROKEN_CODE_PATH" in kinds
    assert "BROKEN_CONFIG_VAR" in kinds

    annotations = format_github_actions_annotations(report["findings"])
    assert any(line.startswith("::error file=vault/Runbook/") for line in annotations)


def test_detects_transitive_upstream_contract_drift() -> None:
    with OpsGraphDB(":memory:") as db:
        db.execute(
            """
            CREATE (down:Service {name: 'checkout-svc'}),
                   (up:Service {name: 'pgbouncer-svc'}),
                   (rb:Runbook {name: 'rb-checkout', title: 'Checkout', drift_status: 'VERIFIED', last_verified_epoch: 100}),
                   (c:Commit {sha: 'c999abc', author: 'sre', epoch: 200, message: 'breaking pool var'}),
                   (v:ConfigVar {name: 'PG_MAX_POOL_SIZE', active_at_head: true, breaking: true, replaced_by: 'POOL_LIMIT'}),
                   (down)-[:DEPENDS_ON]->(up),
                   (rb)-[:GUARDS]->(down),
                   (c)-[:DEPLOYED_TO]->(up),
                   (c)-[:CHANGED_VAR]->(v)
            """
        )
        report = audit_runbook_drift(db, service_filter="checkout-svc")

    assert report["drifted_runbook_count"] == 1
    finding = report["findings"][0]
    assert finding["drift_kind"] == "UPSTREAM_CONTRACT_DRIFT"
    assert finding["upstream_service"] == "pgbouncer-svc"
    assert finding["hop_distance"] == 1
