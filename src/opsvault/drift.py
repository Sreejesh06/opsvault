"""Multi-hop runbook drift detection and GitHub Actions CI annotation formatter."""

from __future__ import annotations

from dataclasses import dataclass, asdict
from typing import Any

from opsvault.db import OpsGraphDB


@dataclass(slots=True)
class DriftFinding:
    runbook: str
    title: str
    service: str
    drift_kind: str
    target_symbol: str
    breaking_commit: str
    commit_author: str
    commit_message: str
    upstream_service: str
    hop_distance: int
    suggested_replacement: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def audit_runbook_drift(
    db: OpsGraphDB,
    service_filter: str | None = None,
) -> dict[str, Any]:
    """Audit direct file/var drift and transitive upstream service contract drift."""
    params: dict[str, Any] = {"service_filter": service_filter or ""}

    # 1. Direct broken CodePath references
    path_res = db.query_readonly(
        """
        MATCH (r:Runbook)-[:GUARDS]->(s:Service)
        WHERE $service_filter = '' OR s.name = $service_filter
        MATCH (r)-[:REFERENCES_PATH]->(p:CodePath)
        OPTIONAL MATCH (c:Commit)-[t:TOUCHED_PATH]->(p)
        WHERE p.exists_at_head = false
           OR (t.change_kind IN ['DELETED', 'RENAMED'] AND c.epoch > coalesce(r.last_verified_epoch, 0))
        WITH r, s, p, c, t
        WHERE p.exists_at_head = false OR c IS NOT NULL
        RETURN r.name AS runbook,
               r.title AS title,
               s.name AS service,
               'BROKEN_CODE_PATH' AS drift_kind,
               p.path AS target_symbol,
               coalesce(c.sha, 'HEAD') AS breaking_commit,
               coalesce(c.author, 'repo-scan') AS commit_author,
               coalesce(c.message, 'Referenced path missing at HEAD') AS commit_message,
               s.name AS upstream_service,
               0 AS hop_distance,
               coalesce(p.replaced_by, t.new_path, '') AS suggested_replacement
        ORDER BY runbook, target_symbol
        """,
        params,
    )

    # 2. Direct broken ConfigVar references
    var_res = db.query_readonly(
        """
        MATCH (r:Runbook)-[:GUARDS]->(s:Service)
        WHERE $service_filter = '' OR s.name = $service_filter
        MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar)
        OPTIONAL MATCH (c:Commit)-[cv:CHANGED_VAR]->(v)
        WHERE v.active_at_head = false
           OR (cv.new_name IS NOT NULL AND c.epoch > coalesce(r.last_verified_epoch, 0))
        WITH r, s, v, c, cv
        WHERE v.active_at_head = false OR (c IS NOT NULL AND cv.new_name IS NOT NULL)
        RETURN r.name AS runbook,
               r.title AS title,
               s.name AS service,
               'BROKEN_CONFIG_VAR' AS drift_kind,
               v.name AS target_symbol,
               coalesce(c.sha, 'HEAD') AS breaking_commit,
               coalesce(c.author, 'repo-scan') AS commit_author,
               coalesce(c.message, 'Config variable removed or renamed') AS commit_message,
               s.name AS upstream_service,
               0 AS hop_distance,
               coalesce(v.replaced_by, cv.new_name, '') AS suggested_replacement
        ORDER BY runbook, target_symbol
        """,
        params,
    )

    # 3. Transitive upstream dependency breaking changes (1..4 hops upstream)
    trans_res = db.query_readonly(
        """
        MATCH (r:Runbook)-[:GUARDS]->(s:Service)
        WHERE $service_filter = '' OR s.name = $service_filter
        MATCH dep_path = (s)-[:DEPENDS_ON]->{1,4}(up:Service)
        MATCH (up)<-[:DEPLOYED_TO]-(c:Commit)-[cv:CHANGED_VAR]->(v:ConfigVar)
        WHERE c.epoch > coalesce(r.last_verified_epoch, 0)
          AND coalesce(v.breaking, false) = true
          AND s.name <> up.name
        RETURN DISTINCT r.name AS runbook,
               r.title AS title,
               s.name AS service,
               'UPSTREAM_CONTRACT_DRIFT' AS drift_kind,
               v.name AS target_symbol,
               c.sha AS breaking_commit,
               coalesce(c.author, 'unknown') AS commit_author,
               coalesce(c.message, '') AS commit_message,
               up.name AS upstream_service,
               length(dep_path) AS hop_distance,
               coalesce(v.replaced_by, cv.new_name, '') AS suggested_replacement
        ORDER BY hop_distance, runbook
        """,
        params,
    )

    seen: set[tuple[str, str, str]] = set()
    findings: list[DriftFinding] = []
    for row in [*path_res.rows, *var_res.rows, *trans_res.rows]:
        key = (str(row["runbook"]), str(row["drift_kind"]), str(row["target_symbol"]))
        if key in seen:
            continue
        seen.add(key)
        findings.append(
            DriftFinding(
                runbook=str(row["runbook"]),
                title=str(row.get("title") or row["runbook"]),
                service=str(row["service"]),
                drift_kind=str(row["drift_kind"]),
                target_symbol=str(row["target_symbol"]),
                breaking_commit=str(row["breaking_commit"]),
                commit_author=str(row["commit_author"]),
                commit_message=str(row["commit_message"]),
                upstream_service=str(row["upstream_service"]),
                hop_distance=int(row["hop_distance"]),
                suggested_replacement=str(row.get("suggested_replacement") or ""),
            )
        )

    total_rb = db.query_readonly("MATCH (r:Runbook) RETURN count(r) AS total").rows[0]["total"]
    drifted_names = sorted({f.runbook for f in findings})
    return {
        "total_runbooks": int(total_rb),
        "drifted_runbook_count": len(drifted_names),
        "drifted_runbooks": drifted_names,
        "finding_count": len(findings),
        "findings": [f.to_dict() for f in findings],
        "query_timings_ms": round(
            path_res.elapsed_ms + var_res.elapsed_ms + trans_res.elapsed_ms, 3
        ),
    }


def format_github_actions_annotations(findings: list[dict[str, Any]]) -> list[str]:
    """Format drift findings as GitHub Actions ::error workflow annotations."""
    lines: list[str] = []
    for f in findings:
        repl = f" -> use `{f['suggested_replacement']}`" if f.get("suggested_replacement") else ""
        hop = (
            f" via {f['hop_distance']}-hop upstream `{f['upstream_service']}`"
            if int(f.get("hop_distance", 0)) > 0
            else ""
        )
        msg = (
            f"[{f['drift_kind']}] `{f['target_symbol']}` invalidated by commit "
            f"{f['breaking_commit']}{hop}{repl}"
        )
        lines.append(
            f"::error file=vault/Runbook/{f['runbook']}.md,line=1,title=Runbook Drift ({f['service']})::{msg}"
        )
    return lines
