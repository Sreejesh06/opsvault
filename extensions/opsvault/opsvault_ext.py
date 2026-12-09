#!/usr/bin/env python3
"""OpsVault native Relate 1.6.0 command extension (MCP stdio client, 2025-06-18).

Calls ONLY `read_cypher` and `report_output` (never `write_cypher`), so it mounts
cleanly against read-only stores and `.rl` bundles with zero sidecar mutations.
"""

from __future__ import annotations

import json
import sys
from typing import Any

PROTOCOL_VERSION = "2025-06-18"
NAME = "opsvault"
VERSION = "0.1.0"


def read_envelope() -> dict[str, Any]:
    """Read the host's one-line JSON flag envelope from stdin before handshake."""
    line = sys.stdin.readline()
    if not line:
        raise SystemExit("mcp: the host wrote no request envelope")
    return json.loads(line)


class Client:
    """Minimal Relate MCP 2025-06-18 stdio JSON-RPC 2.0 client (stdlib-only)."""

    def __init__(self) -> None:
        self._next_id = 0
        self.caps: dict[str, Any] = {}
        self.capacity: dict[str, Any] = {}

    def _send(self, message: dict[str, Any]) -> None:
        sys.stdout.write(json.dumps(message, separators=(",", ":")) + "\n")
        sys.stdout.flush()

    def request(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        self._next_id += 1
        request_id = self._next_id
        self._send({"jsonrpc": "2.0", "id": request_id, "method": method, "params": params})
        while True:
            line = sys.stdin.readline()
            if not line:
                raise SystemExit(f"mcp: the host closed the session before answering {method}")
            message = json.loads(line)
            if message.get("id") != request_id:
                continue
            if "error" in message:
                raise SystemExit(f"mcp: {method} refused: {json.dumps(message['error'])}")
            return message.get("result", {})

    def start(self) -> dict[str, Any]:
        """Read the flag envelope, run initialize handshake, and notify initialized."""
        envelope = read_envelope()
        result = self.request(
            "initialize",
            {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {"name": NAME, "version": VERSION},
            },
        )
        answered = result.get("protocolVersion")
        if answered != PROTOCOL_VERSION:
            raise SystemExit(f"mcp: the host speaks {answered!r}, not {PROTOCOL_VERSION!r}")
        self.caps = result.get("caps", {})
        self.capacity = result.get("capacity", {})
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})
        return envelope

    def call(self, tool: str, arguments: dict[str, Any]) -> dict[str, Any]:
        """Invoke a host MCP tool via tools/call and parse its JSON text payload."""
        result = self.request("tools/call", {"name": tool, "arguments": arguments})
        for block in result.get("content", []):
            if block.get("type") == "text":
                return json.loads(block["text"])
        raise SystemExit(f"mcp: '{tool}' answered no text content")


def _read_rows(client: Client, statement: str, parameters: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    payload: dict[str, Any] = {"statement": statement}
    if parameters:
        payload["parameters"] = parameters
    return list(client.call("read_cypher", payload).get("rows", []))


ALERTS_QUERY = """
MATCH (a:Alert {window_id: $win})-[:FIRED_ON]->(s:Service)
RETURN a.name AS name,
       s.name AS service,
       a.symptom AS symptom,
       a.severity AS severity,
       coalesce(a.occurrence_count, 1) AS occurrence_count,
       coalesce(a.epoch, 0) AS epoch
ORDER BY occurrence_count DESC, service
"""

CAUSAL_COLLAPSE_QUERY = """
MATCH (a:Alert {window_id: $win})-[:FIRED_ON]->(sym:Service)
MATCH (c:Commit)-[:DEPLOYED_TO]->(root:Service)
WHERE c.epoch <= $max_epoch AND c.epoch >= $min_epoch
  AND (
      EXISTS { MATCH (sym)-[:DEPENDS_ON]->*(root) }
      OR (root.tier = 'edge' AND EXISTS { MATCH (root)-[:DEPENDS_ON]->*(sym) })
  )
OPTIONAL MATCH (c)-[:CHANGED_VAR]->(cv:ConfigVar)
OPTIONAL MATCH (c)-[:TOUCHED_PATH]->(cp:CodePath)
WITH root, c,
     collect(DISTINCT sym.name) AS explained_services,
     sum(DISTINCT coalesce(a.occurrence_count, 1)) AS explained_occurrences,
     count(DISTINCT cv) + count(DISTINCT cp) AS change_signals,
     CASE WHEN EXISTS { MATCH (:Alert {window_id: $win})-[:FIRED_ON]->(root) } THEN 1 ELSE 0 END AS root_alerted
RETURN root.name AS root_service,
       coalesce(root.tier, 'unknown') AS root_tier,
       c.sha AS commit_sha,
       coalesce(c.author, 'unknown') AS commit_author,
       coalesce(c.message, '') AS commit_message,
       c.epoch AS commit_epoch,
       explained_services,
       explained_occurrences,
       size(explained_services) AS explained_service_count,
       change_signals,
       root_alerted
ORDER BY explained_service_count DESC, root_alerted DESC, change_signals DESC, commit_epoch DESC
LIMIT 5
"""

MAX_HOPS_QUERY = """
MATCH (a:Alert {window_id: $win})-[:FIRED_ON]->(sym:Service)
MATCH p = shortestPath((sym)-[:DEPENDS_ON*0..6]-(root:Service {name: $root}))
RETURN max(length(p)) AS max_hop
"""

RUNBOOKS_FOR_SCOPE_QUERY = """
MATCH (r:Runbook)-[:GUARDS]->(s:Service)
WHERE s.name = $root OR s.name IN $explained
RETURN r.name AS runbook,
       coalesce(r.title, r.name) AS title,
       coalesce(r.drift_status, 'UNKNOWN') AS drift_status,
       s.name AS service,
       CASE WHEN s.name = $root THEN 1 ELSE 0 END AS guards_root
ORDER BY guards_root DESC, drift_status DESC, runbook ASC
"""

DRIFT_PATH_QUERY = """
MATCH (r:Runbook)-[:GUARDS]->(s:Service)
MATCH (r)-[:REFERENCES_PATH]->(p:CodePath)
OPTIONAL MATCH (c:Commit)-[t:TOUCHED_PATH]->(p)
WHERE p.exists_at_head = false
   OR (t.change_kind IN ['DELETED', 'RENAMED'] AND c.epoch > coalesce(r.last_verified_epoch, 0))
WITH r, s, p, c, t
WHERE p.exists_at_head = false OR c IS NOT NULL
RETURN r.name AS runbook,
       s.name AS service,
       'BROKEN_CODE_PATH' AS drift_kind,
       p.path AS target_symbol,
       coalesce(c.sha, 'HEAD') AS breaking_commit,
       s.name AS upstream_service,
       0 AS hop_distance,
       coalesce(p.replaced_by, t.new_path, '') AS suggested_replacement
ORDER BY runbook, target_symbol
"""

DRIFT_VAR_QUERY = """
MATCH (r:Runbook)-[:GUARDS]->(s:Service)
MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar)
OPTIONAL MATCH (c:Commit)-[cv:CHANGED_VAR]->(v)
WHERE v.active_at_head = false
   OR (cv.new_name IS NOT NULL AND c.epoch > coalesce(r.last_verified_epoch, 0))
WITH r, s, v, c, cv
WHERE v.active_at_head = false OR (c IS NOT NULL AND cv.new_name IS NOT NULL)
RETURN r.name AS runbook,
       s.name AS service,
       'BROKEN_CONFIG_VAR' AS drift_kind,
       v.name AS target_symbol,
       coalesce(c.sha, 'HEAD') AS breaking_commit,
       s.name AS upstream_service,
       0 AS hop_distance,
       coalesce(v.replaced_by, cv.new_name, '') AS suggested_replacement
ORDER BY runbook, target_symbol
"""

DRIFT_TRANSITIVE_QUERY = """
MATCH (r:Runbook)-[:GUARDS]->(s:Service)
MATCH dep_path = (s)-[:DEPENDS_ON]->{1,4}(up:Service)
MATCH (up)<-[:DEPLOYED_TO]-(c:Commit)-[cv:CHANGED_VAR]->(v:ConfigVar)
WHERE c.epoch > coalesce(r.last_verified_epoch, 0)
  AND coalesce(v.breaking, false) = true
  AND s.name <> up.name
RETURN DISTINCT r.name AS runbook,
       s.name AS service,
       'UPSTREAM_CONTRACT_DRIFT' AS drift_kind,
       v.name AS target_symbol,
       c.sha AS breaking_commit,
       up.name AS upstream_service,
       length(dep_path) AS hop_distance,
       coalesce(v.replaced_by, cv.new_name, '') AS suggested_replacement
ORDER BY hop_distance, runbook
"""


def _run_triage(client: Client, storm: str) -> None:
    alerts = _read_rows(client, ALERTS_QUERY, {"win": storm})
    if not alerts:
        raise SystemExit(f"opsvault triage: no alerts found for storm window '{storm}'")

    alerted_services = sorted({str(row["service"]) for row in alerts})
    total_alerts = sum(int(row.get("occurrence_count") or 1) for row in alerts)
    max_epoch = max(int(row.get("epoch") or 0) for row in alerts)
    min_epoch = max(0, max_epoch - 3600)

    candidates = _read_rows(
        client,
        CAUSAL_COLLAPSE_QUERY,
        {"win": storm, "max_epoch": max_epoch, "min_epoch": min_epoch},
    )

    if candidates:
        top = candidates[0]
        root_service = str(top["root_service"])
        root_commit = str(top["commit_sha"])
        commit_author = str(top.get("commit_author") or "unknown")
        commit_message = str(top.get("commit_message") or "")
        explained = sorted(str(s) for s in (top.get("explained_services") or []))
        hop_rows = _read_rows(client, MAX_HOPS_QUERY, {"win": storm, "root": root_service})
        max_hops = int((hop_rows[0].get("max_hop") if hop_rows else 0) or 0)
    else:
        root_service = alerted_services[0]
        root_commit = "unknown"
        commit_author = "unknown"
        commit_message = "No recent deploy commit matched"
        explained = [root_service]
        max_hops = 0

    runbooks = _read_rows(
        client,
        RUNBOOKS_FOR_SCOPE_QUERY,
        {"root": root_service, "explained": explained},
    )
    verified = [r for r in runbooks if str(r.get("drift_status")) == "VERIFIED"]
    drifted = [r for r in runbooks if str(r.get("drift_status")) == "DRIFTED"]

    coverage_pct = round(100.0 * len(explained) / max(1, len(alerted_services)))
    lines = [
        f"opsvault triage [{storm}] -> root cause: {root_service} (commit {root_commit} by {commit_author})",
        f"  collapsed {total_alerts} alerts across {len(explained)}/{len(alerted_services)} services "
        f"(coverage={coverage_pct}%, max_hops={max_hops})",
        f"  commit: {commit_message}",
    ]
    if verified:
        top_v = verified[0]
        lines.append(
            f"  VERIFIED runbook: {top_v['runbook']} (guards {top_v['service']}) — {top_v['title']}"
        )
    if drifted:
        trap_names = ", ".join(f"{d['runbook']} ({d['service']})" for d in drifted[:3])
        lines.append(f"  DRIFTED trap(s) quarantined: {trap_names}")

    client.call(
        "report_output",
        {
            "text": "\n".join(lines),
            "starters": [
                f"MATCH (a:Alert {{window_id: '{storm}'}})-[:FIRED_ON]->(s:Service) RETURN a.name, s.name, a.symptom LIMIT 25",
                f"MATCH p = (sym:Service)-[:DEPENDS_ON]->*(root:Service {{name: '{root_service}'}}) RETURN sym.name, length(p) AS hops ORDER BY hops DESC LIMIT 25",
                f"MATCH (r:Runbook)-[:GUARDS]->(s:Service {{name: '{root_service}'}}) RETURN r.name, r.drift_status, r.title",
            ],
        },
    )


def _run_audit(client: Client) -> None:
    path_rows = _read_rows(client, DRIFT_PATH_QUERY)
    var_rows = _read_rows(client, DRIFT_VAR_QUERY)
    trans_rows = _read_rows(client, DRIFT_TRANSITIVE_QUERY)
    total_rows = _read_rows(client, "MATCH (r:Runbook) RETURN count(r) AS total")
    total_runbooks = int(total_rows[0]["total"]) if total_rows else 0

    seen: set[tuple[str, str, str]] = set()
    findings: list[dict[str, Any]] = []
    for row in [*path_rows, *var_rows, *trans_rows]:
        key = (str(row["runbook"]), str(row["drift_kind"]), str(row["target_symbol"]))
        if key in seen:
            continue
        seen.add(key)
        findings.append(row)

    drifted_runbooks = sorted({str(f["runbook"]) for f in findings})
    lines = [
        f"opsvault audit -> {len(drifted_runbooks)}/{total_runbooks} drifted runbook(s), {len(findings)} finding(s)"
    ]
    for f in findings[:16]:
        repl = f" -> {f['suggested_replacement']}" if f.get("suggested_replacement") else ""
        hop = (
            f" (via {f['hop_distance']}-hop upstream {f['upstream_service']})"
            if int(f.get("hop_distance") or 0) > 0
            else ""
        )
        lines.append(
            f"  [{f['drift_kind']}] {f['runbook']} ({f['service']}): "
            f"{f['target_symbol']}{repl} [commit {f['breaking_commit']}]{hop}"
        )
    if len(findings) > 16:
        lines.append(f"  ... and {len(findings) - 16} more finding(s)")

    client.call(
        "report_output",
        {
            "text": "\n".join(lines),
            "starters": [
                "MATCH (r:Runbook {drift_status: 'DRIFTED'})-[:GUARDS]->(s:Service) RETURN r.name, s.name, r.title LIMIT 25",
                "MATCH (r:Runbook)-[:REFERENCES_VAR]->(v:ConfigVar {active_at_head: false}) RETURN r.name, v.name, v.replaced_by",
                "MATCH (r:Runbook)-[:REFERENCES_PATH]->(p:CodePath {exists_at_head: false}) RETURN r.name, p.path, p.replaced_by",
            ],
        },
    )


def _run_stats(client: Client) -> None:
    node_rows = _read_rows(
        client,
        "MATCH (n) RETURN labels(n)[0] AS label, count(*) AS cnt ORDER BY cnt DESC",
    )
    rel_rows = _read_rows(
        client,
        "MATCH ()-[r]->() RETURN type(r) AS rel, count(*) AS cnt ORDER BY cnt DESC",
    )
    drift_rows = _read_rows(
        client,
        "MATCH (r:Runbook) RETURN r.drift_status AS status, count(*) AS cnt ORDER BY cnt DESC",
    )
    index_rows = _read_rows(
        client,
        "SHOW INDEXES YIELD name, type, entityType RETURN name, type, entityType",
    )

    total_nodes = sum(int(r.get("cnt") or 0) for r in node_rows)
    total_rels = sum(int(r.get("cnt") or 0) for r in rel_rows)
    node_summary = ", ".join(f"{r['label']}={r['cnt']}" for r in node_rows)
    rel_summary = ", ".join(f"{r['rel']}={r['cnt']}" for r in rel_rows)
    drift_summary = ", ".join(f"{r['status']}={r['cnt']}" for r in drift_rows)
    idx_summary = ", ".join(f"{r['name']}({r['type']})" for r in index_rows) or "none"

    lines = [
        f"opsvault stats -> {total_nodes} nodes, {total_rels} relationships",
        f"  labels: {node_summary}",
        f"  rels: {rel_summary}",
        f"  runbooks: {drift_summary}",
        f"  indexes: {idx_summary}",
    ]
    client.call(
        "report_output",
        {
            "text": "\n".join(lines),
            "starters": [
                "MATCH (n) RETURN labels(n)[0] AS label, count(*) AS cnt ORDER BY cnt DESC",
                "MATCH (r:Runbook) RETURN r.drift_status AS status, count(*) AS cnt ORDER BY cnt DESC",
                "SHOW INDEXES YIELD name, type, entityType RETURN name, type, entityType",
            ],
        },
    )


def walk(client: Client, envelope: dict[str, Any]) -> None:
    """Dispatch `opsvault` command extension modes (`triage`, `audit`, `stats`) read-only."""
    mode = str(envelope.get("mode", "triage")).strip().lower() or "triage"
    storm = str(envelope.get("storm", "storm-01")).strip() or "storm-01"

    if mode == "triage":
        _run_triage(client, storm)
    elif mode == "audit":
        _run_audit(client)
    elif mode == "stats":
        _run_stats(client)
    else:
        raise SystemExit(f"opsvault: unknown mode {mode!r}; expected triage, audit, or stats")


def main() -> None:
    client = Client()
    walk(client, client.start())


if __name__ == "__main__":
    main()
