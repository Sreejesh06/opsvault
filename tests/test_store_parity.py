"""Store parity, vault cleanliness, MCP tool registry, and CLI entrypoint tests."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import yaml
import relate
from click.testing import CliRunner

from opsvault.cli import main as cli_main
from opsvault.db import OpsGraphDB
from opsvault.mcp_server import mcp
from opsvault.triage import triage_storm

ROOT = Path(__file__).resolve().parent.parent
VAULT_DIR = ROOT / "vault"
ONTOLOGY_PATH = VAULT_DIR / "ontology.yaml"
STORE_PATH = ROOT / "data" / "opsvault.rl"
SEED_PATH = ROOT / "web" / "public" / "opsvault-seed.json"
BENCH_CASES_PATH = ROOT / "data" / "benchmark_cases.json"

EXPECTED_CLI_COMMANDS = {
    "stats",
    "triage",
    "audit-drift",
    "preflight",
    "ingest",
    "heal",
    "rehearse",
    "scan",
    "query",
    "serve",
}

EXPECTED_MCP_TOOLS = {
    "triage_alert_storm",
    "audit_runbook_drift_tool",
    "query_ops_graph",
    "rehearse_remediation",
    "heal_drifted_runbook",
    "ingest_incident_payload",
    "commit_incident_postmortem",
    "scan_local_repository",
    "preflight_deploy_impact",
}


def test_ontology_store_and_web_seed_parity() -> None:
    ontology = yaml.safe_load(ONTOLOGY_PATH.read_text(encoding="utf-8"))
    seed = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    bench_cases = json.loads(BENCH_CASES_PATH.read_text(encoding="utf-8"))

    ont_labels = set(ontology["nodes"].keys())
    ont_rels = set(ontology["relationships"].keys())

    with OpsGraphDB(STORE_PATH, read_only=True) as db:
        total_nodes = int(db.query_readonly("MATCH (n) RETURN count(n) AS cnt").rows[0]["cnt"])
        total_edges = int(db.query_readonly("MATCH ()-[r]->() RETURN count(r) AS cnt").rows[0]["cnt"])
        node_rows = db.query_readonly(
            "MATCH (n) RETURN labels(n)[0] AS label, count(*) AS cnt ORDER BY label"
        ).rows
        rel_rows = db.query_readonly(
            "MATCH ()-[r]->() RETURN type(r) AS rel, count(*) AS cnt ORDER BY rel"
        ).rows
        rb_rows = db.query_readonly(
            "MATCH (r:Runbook) RETURN r.drift_status AS status, count(*) AS cnt"
        ).rows
        storm_count = int(
            db.query_readonly("MATCH (a:Alert) RETURN count(DISTINCT a.window_id) AS cnt").rows[0]["cnt"]
        )

    store_nodes = {str(r["label"]): int(r["cnt"]) for r in node_rows}
    store_rels = {str(r["rel"]): int(r["cnt"]) for r in rel_rows}
    rb_status = {str(r["status"]): int(r["cnt"]) for r in rb_rows}

    seed_nodes = {str(r["label"]): int(r["cnt"]) for r in seed["meta"]["node_counts"]}
    seed_rels = {str(r["rel"]): int(r["cnt"]) for r in seed["meta"]["rel_counts"]}

    assert set(store_nodes.keys()) == ont_labels
    assert set(store_rels.keys()) == ont_rels
    assert total_nodes == 422
    assert total_edges == 651
    assert storm_count == 10
    assert store_nodes["Service"] == 36
    assert store_nodes["Runbook"] == 72
    assert rb_status == {"VERIFIED": 56, "DRIFTED": 16}

    assert store_nodes == seed_nodes
    assert store_rels == seed_rels
    assert len(seed["storms"]) == 10
    assert len(seed["nodes"]["Service"]) == 36
    assert len(seed["nodes"]["Runbook"]) == 72
    assert len(bench_cases) == 120


def test_vault_contains_no_relate_lock_or_sidecar_files() -> None:
    forbidden: list[str] = []
    for path in VAULT_DIR.rglob("*"):
        name = path.name
        if name.startswith(".relate") or name in {"index.md", "log.md"}:
            forbidden.append(str(path.relative_to(ROOT)))
    assert forbidden == []


def test_mcp_server_exposes_all_9_expected_tools() -> None:
    registered = {tool.name for tool in mcp._tool_manager.list_tools()}
    assert registered == EXPECTED_MCP_TOOLS
    assert len(registered) == 9


def test_cli_help_exits_zero_and_lists_all_10_commands() -> None:
    runner = CliRunner()
    result = runner.invoke(cli_main, ["--help"])
    assert result.exit_code == 0
    for cmd in EXPECTED_CLI_COMMANDS:
        assert cmd in result.output

    proc = subprocess.run(
        [sys.executable, "-m", "opsvault.cli", "--help"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0
    for cmd in EXPECTED_CLI_COMMANDS:
        assert cmd in proc.stdout

    opsvault_bin = Path(sys.executable).parent / "opsvault"
    cli_bin = str(opsvault_bin) if opsvault_bin.exists() else shutil.which("opsvault")
    assert cli_bin is not None, "Expected installed `opsvault` CLI entrypoint"
    bin_proc = subprocess.run(
        [cli_bin, "--help"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert bin_proc.returncode == 0
    for cmd in EXPECTED_CLI_COMMANDS:
        assert cmd in bin_proc.stdout


def test_raw_vault_readonly_triage_produces_zero_sidecar_files() -> None:
    with OpsGraphDB(VAULT_DIR, read_only=True) as db:
        result = triage_storm(db, "storm-01")

    assert result["root_cause"]["service"] == "pgbouncer-primary"
    assert result["recommended_runbooks"]
    assert result["recommended_runbooks"][0]["runbook"] == "rb-pgbouncer-pool-saturation-v2"

    relate_sidecars = [
        str(p.relative_to(ROOT))
        for p in VAULT_DIR.rglob("*")
        if p.name.startswith(".relate")
    ]
    assert relate_sidecars == []


def test_embedded_ontology_and_stats_telemetry() -> None:
    ont_conn = relate.connect(str(STORE_PATH), read_only=True, preview="ontology")
    try:
        rows = [dict(r) for r in ont_conn.execute("CALL db.ontology.get()")]
    finally:
        ont_conn.close()
    assert rows and rows[0]["ontology"]
    ont_doc = yaml.safe_load(str(rows[0]["ontology"]))
    assert ont_doc["id"] == "opsvault-sre-graph"

    runner = CliRunner()
    res = runner.invoke(cli_main, ["-d", str(STORE_PATH), "stats", "--json"])
    assert res.exit_code == 0, res.output
    stats_payload = json.loads(res.output)
    assert stats_payload["memory_usage_bytes"] > 0
    assert stats_payload["embedded_ontology_id"] == "opsvault-sre-graph"

    vault_res = runner.invoke(cli_main, ["-d", str(VAULT_DIR), "stats", "--json"])
    assert vault_res.exit_code == 0, vault_res.output
    vault_payload = json.loads(vault_res.output)
    assert vault_payload["memory_usage_bytes"] > 0
    assert vault_payload["embedded_ontology_id"] == "opsvault-sre-graph"
    assert [p for p in VAULT_DIR.rglob("*") if p.name.startswith(".relate")] == []
