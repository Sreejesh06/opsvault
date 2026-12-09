"""Tests for the 9-tool OpsVault MCP server (`opsvault-mcp`)."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from opsvault.mcp_server import (
    audit_runbook_drift_tool,
    commit_incident_postmortem,
    query_ops_graph,
    rehearse_remediation,
    triage_alert_storm,
)


def test_mcp_readonly_and_triage_tools() -> None:
    triaged = json.loads(triage_alert_storm("storm-01"))
    assert triaged["root_cause"]["service"] == "pgbouncer-primary"

    drift = json.loads(audit_runbook_drift_tool())
    assert drift["drifted_runbook_count"] == 16

    blocked = json.loads(query_ops_graph("MATCH (n) DETACH DELETE n"))
    assert blocked["blocked"] is True

    ok = json.loads(query_ops_graph("MATCH (s:Service) RETURN count(s) AS cnt"))
    assert ok["rows"][0]["cnt"] == 36


def test_mcp_rehearse_and_commit_postmortem_on_isolated_store(tmp_path: Path) -> None:
    store = tmp_path / "mcp_test.rl"
    shutil.copy2("data/opsvault.rl", store)

    rehearsal = json.loads(
        rehearse_remediation(
            runbook_name="rb-pgbouncer-pool-saturation-legacy",
            old_var="DB_POOL_MAX",
            new_var="PG_MAX_POOL_SIZE",
            database=str(store),
        )
    )
    assert rehearsal["rolled_back"] is True
    assert rehearsal["before"][0]["drifted_count"] == 16
    assert rehearsal["during_transaction"][0]["drifted_count"] == 15
    assert rehearsal["after_rollback"][0]["drifted_count"] == 16

    committed = json.loads(
        commit_incident_postmortem(
            incident_id="inc-test-999",
            root_service="pgbouncer-primary",
            commit_sha="c112a90",
            summary="Pool saturation using postgres://u:secret@host/db resolved.",
            runbook_name="rb-pgbouncer-pool-saturation-v2",
            explained_services=["web-storefront", "checkout-orchestrator"],
            database=str(store),
        )
    )
    assert committed["bookmark"].startswith("relate:")
    assert committed["scrubbed_redactions"] == 1
    assert committed["verified"][0]["incident"] == "inc-test-999"
