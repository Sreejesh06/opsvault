"""Pre-deploy counterfactual blast-radius simulator and historical outage deja-vu engine."""

from __future__ import annotations

import time
from typing import Any

from opsvault.db import OpsGraphDB, ReadOnlyBoundaryError
from opsvault.drift import audit_runbook_drift
from opsvault.embeddings import EMBEDDING_DIM, embed_text


def _has_index(db: OpsGraphDB, index_name: str) -> bool:
    """Return True when the named Relate index exists on the open database."""
    try:
        rows = db.query_readonly("SHOW INDEXES").rows
    except Exception:
        return False
    for row in rows:
        name = row.get("name") or row.get("index_name") or ""
        if str(name) == index_name:
            return True
    return False


def _sanitize_codepath_name(path_str: str) -> str:
    """Build a canonical CodePath key matching vault ingestion naming."""
    return "cp-" + path_str.strip().lstrip("/").replace("/", "-")


def _query_blast_radius(db: OpsGraphDB, service: str) -> list[dict[str, Any]]:
    """Compute downstream services depending on the target service within 1..5 hops."""
    res = db.query_readonly(
        """
        MATCH dep_path = (affected:Service)-[:DEPENDS_ON]->{1,5}(target:Service {name: $service})
        WHERE affected.name <> $service
        WITH affected, min(length(dep_path)) AS min_hop
        OPTIONAL MATCH (rb:Runbook)-[:GUARDS]->(affected)
        RETURN affected.name AS service,
               coalesce(affected.tier, 'unknown') AS tier,
               coalesce(affected.owner, 'unknown') AS owner,
               min_hop AS hop_distance,
               count(DISTINCT rb) AS runbook_count
        ORDER BY hop_distance ASC, affected.name ASC
        """,
        {"service": service},
    )
    return [
        {
            "service": str(row["service"]),
            "tier": str(row["tier"]),
            "owner": str(row["owner"]),
            "hop_distance": int(row["hop_distance"]),
            "runbook_count": int(row["runbook_count"]),
        }
        for row in res.rows
    ]


def _query_historical_dejavu(
    db: OpsGraphDB,
    query_text: str,
    scope_services: set[str],
    limit: int = 3,
) -> list[dict[str, Any]]:
    """Find similar past incidents via incident_embed VECTOR INDEX with graph overlap."""
    query_vec = embed_text(query_text)
    if _has_index(db, "incident_embed"):
        res = db.query_readonly(
            f"""
            MATCH (i:Incident)
            SEARCH i IN (VECTOR INDEX incident_embed FOR vector($vec, {EMBEDDING_DIM}, FLOAT32) LIMIT 8)
            SCORE AS sim_score
            OPTIONAL MATCH (i)-[:IMPACTED_SERVICE]->(s:Service)
            OPTIONAL MATCH (i)-[:CAUSED_BY]->(c:Commit)
            OPTIONAL MATCH (i)-[:RESOLVED_WITH]->(r:Runbook)
            RETURN i.name AS incident,
                   i.title AS title,
                   i.severity AS severity,
                   coalesce(i.mttr_minutes, 0) AS mttr_minutes,
                   sim_score,
                   collect(DISTINCT s.name) AS impacted_services,
                   head(collect(DISTINCT c.sha)) AS commit_sha,
                   head(collect(DISTINCT r.name)) AS resolved_runbook
            """,
            {"vec": query_vec},
        )
    else:
        res = db.query_readonly(
            f"""
            MATCH (i:Incident)
            WHERE i.embedding IS NOT NULL
            WITH i, vector.similarity.cosine(i.embedding, vector($vec, {EMBEDDING_DIM}, FLOAT32)) AS sim_score
            ORDER BY sim_score DESC
            LIMIT 8
            OPTIONAL MATCH (i)-[:IMPACTED_SERVICE]->(s:Service)
            OPTIONAL MATCH (i)-[:CAUSED_BY]->(c:Commit)
            OPTIONAL MATCH (i)-[:RESOLVED_WITH]->(r:Runbook)
            RETURN i.name AS incident,
                   i.title AS title,
                   i.severity AS severity,
                   coalesce(i.mttr_minutes, 0) AS mttr_minutes,
                   sim_score,
                   collect(DISTINCT s.name) AS impacted_services,
                   head(collect(DISTINCT c.sha)) AS commit_sha,
                   head(collect(DISTINCT r.name)) AS resolved_runbook
            """,
            {"vec": query_vec},
        )

    matches: list[dict[str, Any]] = []
    for row in res.rows:
        impacted = [str(s) for s in (row.get("impacted_services") or []) if s]
        shared = sorted(scope_services.intersection(impacted))
        sim = float(row.get("sim_score") or 0.0)
        # Rank matches with both dense similarity and direct blast-radius overlap first
        combined_rank = round(sim + (0.25 if shared else 0.0), 4)
        matches.append(
            {
                "incident": str(row["incident"]),
                "title": str(row.get("title") or row["incident"]),
                "severity": str(row.get("severity") or "sev2"),
                "mttr_minutes": int(row.get("mttr_minutes") or 0),
                "similarity_score": round(sim, 4),
                "combined_rank": combined_rank,
                "impacted_services": impacted,
                "shared_blast_services": shared,
                "commit_sha": str(row.get("commit_sha") or ""),
                "resolved_runbook": str(row.get("resolved_runbook") or ""),
            }
        )

    matches.sort(key=lambda item: (-item["combined_rank"], -item["similarity_score"], item["incident"]))
    return matches[:limit]


def _classify_verdict(
    newly_broken_count: int,
    downstream_count: int,
    edge_exposed_count: int,
    blind_spot_count: int,
) -> tuple[str, str]:
    """Return a deterministic pre-deploy safety verdict and human-readable summary."""
    high_blast = downstream_count >= 5 or edge_exposed_count > 0 or blind_spot_count >= 2
    if newly_broken_count > 0 and (downstream_count >= 3 or edge_exposed_count > 0):
        return (
            "BLOCK_DRIFT_AND_HIGH_BLAST",
            (
                f"Deploy breaks {newly_broken_count} runbook verification check(s) across "
                f"{downstream_count} downstream service(s)"
                + (f" including {edge_exposed_count} edge service(s)." if edge_exposed_count else ".")
            ),
        )
    if newly_broken_count > 0:
        return (
            "WARN_RUNBOOK_DRIFT",
            f"Deploy invalidates {newly_broken_count} runbook symbol/contract reference(s); heal runbooks first.",
        )
    if high_blast:
        return (
            "WARN_HIGH_BLAST_RADIUS",
            (
                f"No runbooks broken, but change reaches {downstream_count} downstream service(s) "
                f"({edge_exposed_count} edge, {blind_spot_count} unguarded blind spot(s))."
            ),
        )
    return (
        "SAFE_TO_DEPLOY",
        f"Zero runbooks invalidated across {downstream_count} downstream dependency service(s).",
    )


def preflight_change(
    db: OpsGraphDB,
    service: str,
    rename_var: tuple[str, str] | None = None,
    delete_path: str | None = None,
    summary: str = "",
) -> dict[str, Any]:
    """Simulate a proposed change in an uncommitted Relate transaction and roll back cleanly."""
    if db.read_only:
        raise ReadOnlyBoundaryError(
            "preflight_change requires a writable OpsGraphDB connection to execute and roll back counterfactual transactions."
        )

    started = time.perf_counter()
    svc_rows = db.query_readonly(
        """
        MATCH (s:Service {name: $service})
        RETURN s.name AS name,
               coalesce(s.tier, 'unknown') AS tier,
               coalesce(s.owner, 'unknown') AS owner
        """,
        {"service": service},
    ).rows
    if not svc_rows:
        raise ValueError(f"Service '{service}' was not found in the OpsVault graph.")

    service_tier = str(svc_rows[0]["tier"])
    service_owner = str(svc_rows[0]["owner"])

    baseline_audit = audit_runbook_drift(db)
    baseline_keys = {
        (f["runbook"], f["drift_kind"], f["target_symbol"])
        for f in baseline_audit["findings"]
    }

    commit_name = f"commit-preflight-{int(time.time() * 1000)}"
    commit_sha = commit_name.replace("commit-", "")[:16]
    commit_epoch = 2_000_000_000
    change_summary = summary.strip() or (
        f"preflight simulation on {service}"
        + (f" rename {rename_var[0]}->{rename_var[1]}" if rename_var else "")
        + (f" delete {delete_path}" if delete_path else "")
    )

    newly_broken: list[dict[str, Any]] = []
    db.conn.autocommit = False
    try:
        db.conn.execute(
            """
            MATCH (s:Service {name: $service})
            MERGE (c:Commit {name: $commit_name})
            SET c.sha = $sha,
                c.author = 'preflight-simulator',
                c.epoch = $epoch,
                c.message = $message
            MERGE (c)-[:DEPLOYED_TO]->(s)
            """,
            {
                "service": service,
                "commit_name": commit_name,
                "sha": commit_sha,
                "epoch": commit_epoch,
                "message": change_summary,
            },
        ).consume()

        if rename_var is not None:
            old_var, new_var = rename_var
            db.conn.execute(
                """
                MATCH (c:Commit {name: $commit_name})
                MERGE (v:ConfigVar {name: $old_var})
                SET v.active_at_head = false,
                    v.breaking = true,
                    v.replaced_by = $new_var
                MERGE (c)-[cv:CHANGED_VAR]->(v)
                SET cv.new_name = $new_var
                """,
                {
                    "commit_name": commit_name,
                    "old_var": old_var,
                    "new_var": new_var,
                },
            ).consume()

        if delete_path:
            existing_paths = db.query_readonly(
                "MATCH (p:CodePath) WHERE p.path = $path_str OR p.name = $path_name RETURN p.name AS name LIMIT 1",
                {"path_str": delete_path, "path_name": _sanitize_codepath_name(delete_path)},
            ).rows
            resolved_path_name = (
                str(existing_paths[0]["name"])
                if existing_paths
                else _sanitize_codepath_name(delete_path)
            )
            db.conn.execute(
                """
                MATCH (c:Commit {name: $commit_name})
                MERGE (p:CodePath {name: $path_name})
                ON CREATE SET p.path = $path_str
                SET p.exists_at_head = false,
                    p.replaced_by = coalesce(p.replaced_by, '')
                MERGE (c)-[tp:TOUCHED_PATH]->(p)
                SET tp.change_kind = 'DELETED'
                """,
                {
                    "commit_name": commit_name,
                    "path_name": resolved_path_name,
                    "path_str": delete_path,
                },
            ).consume()

        after_audit = audit_runbook_drift(db)
        for finding in after_audit["findings"]:
            key = (finding["runbook"], finding["drift_kind"], finding["target_symbol"])
            if key not in baseline_keys:
                newly_broken.append(finding)
    finally:
        db.conn.rollback()
        db.conn.autocommit = True

    remaining_commits = db.query_readonly(
        "MATCH (c:Commit {name: $commit_name}) RETURN count(c) AS cnt",
        {"commit_name": commit_name},
    ).rows[0]["cnt"]

    downstream = _query_blast_radius(db, service)
    downstream_names = [row["service"] for row in downstream]
    edge_exposed = [row["service"] for row in downstream if row["tier"] == "edge"]
    blind_spots = [row["service"] for row in downstream if row["runbook_count"] == 0]
    impacted_teams = sorted({service_owner, *(row["owner"] for row in downstream)} - {"unknown"})
    collateral_teams = sorted(set(impacted_teams) - {service_owner})

    query_parts = [service, service_owner, change_summary]
    if rename_var:
        query_parts.extend([rename_var[0], rename_var[1], "config var rename env timeout rotation"])
    if delete_path:
        query_parts.extend([delete_path, "deleted path missing module"])
    dejavu = _query_historical_dejavu(
        db,
        query_text=" ".join(p for p in query_parts if p),
        scope_services={service, *downstream_names},
        limit=3,
    )

    verdict, verdict_reason = _classify_verdict(
        newly_broken_count=len(newly_broken),
        downstream_count=len(downstream),
        edge_exposed_count=len(edge_exposed),
        blind_spot_count=len(blind_spots),
    )

    return {
        "service": service,
        "service_tier": service_tier,
        "service_owner": service_owner,
        "proposed_change": {
            "rename_var": list(rename_var) if rename_var else None,
            "delete_path": delete_path,
            "summary": change_summary,
        },
        "verdict": verdict,
        "verdict_reason": verdict_reason,
        "rolled_back": True,
        "synthetic_commit_cleaned": int(remaining_commits) == 0,
        "blast_radius": {
            "downstream_count": len(downstream),
            "downstream_services": downstream,
            "edge_exposed": edge_exposed,
            "blind_spot_services": blind_spots,
            "impacted_teams": impacted_teams,
            "collateral_teams_woken_without_graph": collateral_teams,
        },
        "newly_broken_runbooks": newly_broken,
        "historical_dejavu": dejavu,
        "elapsed_ms": round((time.perf_counter() - started) * 1000.0, 2),
    }
