"""9-tool MCP server (`opsvault-mcp`) exposing Relate SRE causal graphs to coding & ops agents."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from mcp.server.mcpserver import MCPServer

from opsvault.db import OpsGraphDB, ReadOnlyBoundaryError
from opsvault.drift import audit_runbook_drift
from opsvault.healer import heal_runbook, record_postmortem
from opsvault.ingestors import ingest_payload
from opsvault.preflight import preflight_change
from opsvault.scanner import scan_repository
from opsvault.triage import triage_storm

DEFAULT_DB = os.getenv("OPSVAULT_DB", "data/opsvault.rl")
DEFAULT_VAULT = os.getenv("OPSVAULT_VAULT", "vault")
mcp = MCPServer("opsvault-mcp")


@mcp.tool()
def triage_alert_storm(window_id: str, database: str = DEFAULT_DB) -> str:
    """Collapse cascading downstream alerts onto upstream root commits and return verified runbooks."""
    with OpsGraphDB(database, read_only=True) as db:
        return json.dumps(triage_storm(db, window_id=window_id), indent=2, default=str)


@mcp.tool()
def audit_runbook_drift_tool(service: str = "", database: str = DEFAULT_DB) -> str:
    """Detect direct and transitive multi-hop runbook drift against commits at HEAD."""
    with OpsGraphDB(database, read_only=True) as db:
        return json.dumps(
            audit_runbook_drift(db, service_filter=service or None),
            indent=2,
            default=str,
        )


@mcp.tool()
def query_ops_graph(cypher: str, database: str = DEFAULT_DB) -> str:
    """Execute a read-only Cypher query guarded by Relate's conn.classify() planner gate."""
    with OpsGraphDB(database, read_only=True) as db:
        try:
            res = db.query_readonly(cypher)
            return json.dumps(res.to_dict(), indent=2, default=str)
        except ReadOnlyBoundaryError as exc:
            return json.dumps({"blocked": True, "error": str(exc)}, indent=2)


@mcp.tool()
def rehearse_remediation(
    runbook_name: str,
    old_var: str,
    new_var: str,
    database: str = DEFAULT_DB,
) -> str:
    """Rehearse patching a drifted runbook inside an uncommitted Relate transaction and roll back."""
    statements = [
        (
            """
            MATCH (r:Runbook {name: $rb})-[rel:REFERENCES_VAR]->(oldv:ConfigVar {name: $old_var})
            MERGE (newv:ConfigVar {name: $new_var})
            ON CREATE SET newv.active_at_head = true, newv.breaking = false
            DELETE rel
            MERGE (r)-[:REFERENCES_VAR]->(newv)
            SET r.drift_status = 'VERIFIED'
            """,
            {"rb": runbook_name, "old_var": old_var, "new_var": new_var},
        )
    ]
    verify_cypher = (
        "MATCH (r:Runbook) "
        "RETURN sum(CASE WHEN r.drift_status = 'DRIFTED' THEN 1 ELSE 0 END) AS drifted_count, "
        "sum(CASE WHEN r.drift_status = 'VERIFIED' THEN 1 ELSE 0 END) AS verified_count"
    )
    with OpsGraphDB(database) as db:
        result = db.rehearse_transaction(statements, verify_cypher=verify_cypher)
    return json.dumps(result, indent=2, default=str)


@mcp.tool()
def heal_drifted_runbook(
    runbook_name: str,
    apply: bool = False,
    database: str = DEFAULT_DB,
    vault_dir: str = DEFAULT_VAULT,
) -> str:
    """Rehearse or commit edge rewiring for a drifted runbook and emit/apply its Markdown diff."""
    with OpsGraphDB(database) as db:
        result = heal_runbook(db, runbook_name=runbook_name, vault_dir=Path(vault_dir), apply=apply)
    return json.dumps(result, indent=2, default=str)


@mcp.tool()
def ingest_incident_payload(
    payload_json: str,
    fmt: str = "",
    database: str = DEFAULT_DB,
) -> str:
    """Scrub, ingest, and triage a Sentry, Alertmanager, PagerDuty v2, or OTLP JSON payload."""
    raw: dict[str, Any] = json.loads(payload_json)
    with OpsGraphDB(database) as db:
        result = ingest_payload(db, raw, fmt=fmt or None)
    return json.dumps(result, indent=2, default=str)


@mcp.tool()
def commit_incident_postmortem(
    incident_id: str,
    root_service: str,
    commit_sha: str,
    summary: str,
    runbook_name: str,
    explained_services: list[str] | None = None,
    database: str = DEFAULT_DB,
    vault_dir: str = "",
) -> str:
    """Scrub secrets, synthesize a blameless postmortem, commit to Relate, and optionally sync Markdown."""
    with OpsGraphDB(database) as db:
        result = record_postmortem(
            db,
            incident_id=incident_id,
            root_service=root_service,
            commit_sha=commit_sha,
            summary=summary,
            runbook_name=runbook_name,
            explained_services=explained_services,
            vault_dir=Path(vault_dir) if vault_dir else None,
        )
    return json.dumps(result, indent=2, default=str)


@mcp.tool()
def scan_local_repository(repo_path: str, output_store: str = "data/scanned.rl") -> str:
    """Scan any real local Git repo + Compose/K8s manifests + Markdown docs into a Relate .rl store."""
    return json.dumps(scan_repository(Path(repo_path), Path(output_store)), indent=2, default=str)


@mcp.tool()
def preflight_deploy_impact(
    service: str = "",
    rename_var: str = "",
    delete_path: str = "",
    summary: str = "",
    patch_text: str = "",
    database: str = DEFAULT_DB,
) -> str:
    """Simulate a proposed deploy, config change, or unified git diff in an uncommitted Relate transaction, then roll back."""
    if not service.strip() and not patch_text.strip():
        return json.dumps({"error": "Provide either service or patch_text."}, indent=2)

    parsed_rename: tuple[str, str] | None = None
    if rename_var.strip():
        if "=" not in rename_var:
            return json.dumps({"error": "rename_var must be in OLD=NEW format."}, indent=2)
        old_v, new_v = rename_var.split("=", 1)
        parsed_rename = (old_v.strip(), new_v.strip())
    with OpsGraphDB(database, read_only=False) as db:
        result = preflight_change(
            db,
            service=service.strip() or None,
            rename_var=parsed_rename,
            delete_path=delete_path.strip() or None,
            summary=summary,
            patch_text=patch_text.strip() or None,
        )
    return json.dumps(result, indent=2, default=str)


def main() -> None:
    mcp.run()


if __name__ == "__main__":
    main()
