"""Pre-deploy counterfactual blast-radius simulator and historical outage deja-vu engine."""

from __future__ import annotations

import re
import time
from typing import Any

from opsvault.db import OpsGraphDB, ReadOnlyBoundaryError
from opsvault.drift import audit_runbook_drift
from opsvault.embeddings import EMBEDDING_DIM, embed_text

_REMOVED_VAR_RE = re.compile(r"^-\s*(?:export\s+)?([A-Z][A-Z0-9_]{2,})\s*(?:=|:)\s*.*$")
_ADDED_VAR_RE = re.compile(r"^\+\s*(?:export\s+)?([A-Z][A-Z0-9_]{2,})\s*(?:=|:)\s*.*$")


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


def _dedupe(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        if item and item not in seen:
            seen.add(item)
            out.append(item)
    return out


def _strip_diff_prefix(path_token: str) -> str | None:
    cleaned = path_token.strip()
    if not cleaned or cleaned == "/dev/null":
        return None
    if cleaned.startswith("a/") or cleaned.startswith("b/"):
        cleaned = cleaned[2:]
    return cleaned or None


def _resolve_service_from_diff(
    db: OpsGraphDB,
    candidate_vars: list[str],
    candidate_paths: list[str],
) -> tuple[str | None, str]:
    """Resolve owning Service from Relate graph via Runbook->GUARDS, Commit->DEPLOYED_TO, or path match."""
    path_names = _dedupe([_sanitize_codepath_name(p) for p in candidate_paths])

    if candidate_vars:
        rows = db.query_readonly(
            """
            MATCH (r:Runbook)-[:REFERENCES_VAR]->(v:ConfigVar)
            WHERE v.name IN $vars
            MATCH (r)-[:GUARDS]->(s:Service)
            RETURN s.name AS service,
                   max(CASE WHEN r.drift_status = 'VERIFIED' THEN 1 ELSE 0 END) AS is_verified,
                   count(DISTINCT r) AS score
            ORDER BY is_verified DESC, score DESC, service ASC
            LIMIT 1
            """,
            {"vars": candidate_vars},
        ).rows
        if rows:
            return str(rows[0]["service"]), "runbook_config_var"

    if candidate_paths:
        rows = db.query_readonly(
            """
            MATCH (r:Runbook)-[:REFERENCES_PATH]->(p:CodePath)
            WHERE p.path IN $paths OR p.name IN $path_names
            MATCH (r)-[:GUARDS]->(s:Service)
            RETURN s.name AS service,
                   max(CASE WHEN r.drift_status = 'VERIFIED' THEN 1 ELSE 0 END) AS is_verified,
                   count(DISTINCT r) AS score
            ORDER BY is_verified DESC, score DESC, service ASC
            LIMIT 1
            """,
            {"paths": candidate_paths, "path_names": path_names},
        ).rows
        if rows:
            return str(rows[0]["service"]), "runbook_code_path"

    if candidate_vars:
        rows = db.query_readonly(
            """
            MATCH (c:Commit)-[:CHANGED_VAR]->(v:ConfigVar)
            WHERE v.name IN $vars
            MATCH (c)-[:DEPLOYED_TO]->(s:Service)
            RETURN s.name AS service, count(DISTINCT c) AS score
            ORDER BY score DESC, service ASC
            LIMIT 1
            """,
            {"vars": candidate_vars},
        ).rows
        if rows:
            return str(rows[0]["service"]), "commit_config_var"

    if candidate_paths:
        rows = db.query_readonly(
            """
            MATCH (c:Commit)-[:TOUCHED_PATH]->(p:CodePath)
            WHERE p.path IN $paths OR p.name IN $path_names
            MATCH (c)-[:DEPLOYED_TO]->(s:Service)
            RETURN s.name AS service, count(DISTINCT c) AS score
            ORDER BY score DESC, service ASC
            LIMIT 1
            """,
            {"paths": candidate_paths, "path_names": path_names},
        ).rows
        if rows:
            return str(rows[0]["service"]), "commit_code_path"

    if candidate_paths:
        svc_rows = db.query_readonly("MATCH (s:Service) RETURN s.name AS name ORDER BY s.name").rows
        service_names = [str(r["name"]) for r in svc_rows]
        lowered_paths = [p.lower() for p in candidate_paths]
        for svc in service_names:
            underscored = svc.replace("-", "_")
            if any(svc in p or underscored in p for p in lowered_paths):
                return svc, "path_service_match"

    return None, "unresolved"


def parse_unified_diff_for_preflight(
    db: OpsGraphDB,
    patch_text: str,
    explicit_service: str | None = None,
) -> dict[str, Any]:
    """Parse a unified git diff / patch into ConfigVar renames, deleted paths, and resolved Service."""
    if not patch_text or not patch_text.strip():
        raise ValueError("Unified diff patch text is empty.")

    rename_vars: list[tuple[str, str]] = []
    seen_renames: set[tuple[str, str]] = set()
    delete_paths: list[str] = []
    renamed_paths: list[tuple[str, str]] = []
    touched_paths: list[str] = []
    mentioned_vars: list[str] = []

    current: dict[str, Any] | None = None
    hunk_removed: list[str] = []
    hunk_added: list[str] = []
    in_hunk = False

    def _flush_hunk() -> None:
        nonlocal hunk_removed, hunk_added
        if not hunk_removed and not hunk_added:
            return
        added_set = set(hunk_added)
        removed_set = set(hunk_removed)
        removed_only = _dedupe([v for v in hunk_removed if v not in added_set])
        added_only = _dedupe([v for v in hunk_added if v not in removed_set])
        for old_v, new_v in zip(removed_only, added_only):
            pair = (old_v, new_v)
            if pair not in seen_renames:
                seen_renames.add(pair)
                rename_vars.append(pair)
        mentioned_vars.extend(hunk_removed)
        mentioned_vars.extend(hunk_added)
        hunk_removed = []
        hunk_added = []

    def _flush_file() -> None:
        nonlocal current, in_hunk
        _flush_hunk()
        in_hunk = False
        if not current:
            return
        old_f = current.get("old_file")
        new_f = current.get("new_file")
        r_from = current.get("rename_from")
        r_to = current.get("rename_to")
        for p in (old_f, new_f, r_from, r_to):
            if p:
                touched_paths.append(p)
        if current.get("is_deleted") and old_f:
            delete_paths.append(old_f)
        if r_from and r_to and r_from != r_to:
            delete_paths.append(r_from)
            renamed_paths.append((r_from, r_to))
        current = None

    for raw_line in patch_text.splitlines():
        if raw_line.startswith("diff --git "):
            _flush_file()
            parts = raw_line.split()
            old_p = _strip_diff_prefix(parts[2]) if len(parts) >= 4 else None
            new_p = _strip_diff_prefix(parts[3]) if len(parts) >= 4 else None
            current = {
                "old_file": old_p,
                "new_file": new_p,
                "is_deleted": False,
                "rename_from": None,
                "rename_to": None,
            }
            continue

        if raw_line.startswith("--- ") and not in_hunk:
            # Handle plain `diff -u` patches without a `diff --git` header
            if current is None:
                current = {
                    "old_file": None,
                    "new_file": None,
                    "is_deleted": False,
                    "rename_from": None,
                    "rename_to": None,
                }
            token = raw_line[4:].split("\t", 1)[0]
            parsed_old = _strip_diff_prefix(token)
            if parsed_old is not None:
                current["old_file"] = parsed_old
            continue

        if raw_line.startswith("+++ ") and current is not None and not in_hunk:
            token = raw_line[4:].split("\t", 1)[0]
            if token.strip() == "/dev/null":
                current["is_deleted"] = True
                current["new_file"] = None
            else:
                current["new_file"] = _strip_diff_prefix(token)
            continue

        if current is None:
            continue

        if raw_line.startswith("deleted file mode"):
            current["is_deleted"] = True
            continue
        if raw_line.startswith("rename from "):
            current["rename_from"] = _strip_diff_prefix(raw_line[len("rename from "):])
            continue
        if raw_line.startswith("rename to "):
            current["rename_to"] = _strip_diff_prefix(raw_line[len("rename to "):])
            continue
        if raw_line.startswith("@@ "):
            _flush_hunk()
            in_hunk = True
            continue

        if in_hunk:
            if raw_line.startswith("-") and not raw_line.startswith("---"):
                m = _REMOVED_VAR_RE.match(raw_line)
                if m:
                    hunk_removed.append(m.group(1))
            elif raw_line.startswith("+") and not raw_line.startswith("+++"):
                m = _ADDED_VAR_RE.match(raw_line)
                if m:
                    hunk_added.append(m.group(1))

    _flush_file()

    delete_paths = _dedupe(delete_paths)
    touched_paths = _dedupe(touched_paths)
    mentioned_vars = _dedupe(mentioned_vars)

    if explicit_service and explicit_service.strip():
        resolved_service = explicit_service.strip()
        resolved_from = "explicit"
    else:
        candidate_vars = _dedupe([*(o for o, _ in rename_vars), *(n for _, n in rename_vars), *mentioned_vars])
        candidate_paths = _dedupe([*delete_paths, *(p for p, _ in renamed_paths), *touched_paths])
        resolved_service_opt, resolved_from = _resolve_service_from_diff(db, candidate_vars, candidate_paths)
        if not resolved_service_opt:
            raise ValueError(
                "Could not automatically resolve owning Service from diff; pass --service explicitly."
            )
        resolved_service = resolved_service_opt

    summary_parts = [f"diff preflight on {resolved_service}"]
    if rename_vars:
        summary_parts.append("rename " + ", ".join(f"{o}->{n}" for o, n in rename_vars))
    if delete_paths:
        summary_parts.append("delete " + ", ".join(delete_paths))
    if not rename_vars and not delete_paths and touched_paths:
        summary_parts.append("touch " + ", ".join(touched_paths[:3]))

    return {
        "service": resolved_service,
        "resolved_from": resolved_from,
        "rename_vars": rename_vars,
        "delete_paths": delete_paths,
        "renamed_paths": renamed_paths,
        "touched_paths": touched_paths,
        "summary": "; ".join(summary_parts),
    }


def preflight_change(
    db: OpsGraphDB,
    service: str | None = None,
    rename_var: tuple[str, str] | None = None,
    delete_path: str | None = None,
    summary: str = "",
    rename_vars: list[tuple[str, str]] | None = None,
    delete_paths: list[str] | None = None,
    patch_text: str | None = None,
) -> dict[str, Any]:
    """Simulate a proposed change in an uncommitted Relate transaction and roll back cleanly."""
    if db.read_only:
        raise ReadOnlyBoundaryError(
            "preflight_change requires a writable OpsGraphDB connection to execute and roll back counterfactual transactions."
        )

    started = time.perf_counter()
    diff_meta: dict[str, Any] | None = None

    effective_renames: list[tuple[str, str]] = []
    seen_renames: set[tuple[str, str]] = set()
    effective_deletes: list[str] = []
    renamed_path_map: dict[str, str] = {}

    if patch_text and patch_text.strip():
        parsed = parse_unified_diff_for_preflight(db, patch_text, explicit_service=service)
        service = parsed["service"]
        diff_meta = {
            "resolved_from": parsed["resolved_from"],
            "touched_paths": parsed["touched_paths"],
            "renamed_paths": [list(p) for p in parsed["renamed_paths"]],
        }
        for pair in parsed["rename_vars"]:
            if pair not in seen_renames:
                seen_renames.add(pair)
                effective_renames.append(pair)
        effective_deletes.extend(parsed["delete_paths"])
        for old_p, new_p in parsed["renamed_paths"]:
            renamed_path_map[old_p] = new_p
        if not summary.strip():
            summary = parsed["summary"]

    if not service or not service.strip():
        raise ValueError("Target service is required when no patch diff is provided.")
    service = service.strip()

    if rename_var is not None and rename_var not in seen_renames:
        seen_renames.add(rename_var)
        effective_renames.append(rename_var)
    for pair in rename_vars or []:
        if pair not in seen_renames:
            seen_renames.add(pair)
            effective_renames.append(pair)

    if delete_path:
        effective_deletes.append(delete_path)
    if delete_paths:
        effective_deletes.extend(delete_paths)
    effective_deletes = _dedupe(effective_deletes)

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
        + (f" rename {', '.join(f'{o}->{n}' for o, n in effective_renames)}" if effective_renames else "")
        + (f" delete {', '.join(effective_deletes)}" if effective_deletes else "")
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

        for old_var, new_var in effective_renames:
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

        for del_path in effective_deletes:
            existing_paths = db.query_readonly(
                "MATCH (p:CodePath) WHERE p.path = $path_str OR p.name = $path_name RETURN p.name AS name LIMIT 1",
                {"path_str": del_path, "path_name": _sanitize_codepath_name(del_path)},
            ).rows
            resolved_path_name = (
                str(existing_paths[0]["name"])
                if existing_paths
                else _sanitize_codepath_name(del_path)
            )
            replaced_path = renamed_path_map.get(del_path, "")
            change_kind = "RENAMED" if replaced_path else "DELETED"
            db.conn.execute(
                """
                MATCH (c:Commit {name: $commit_name})
                MERGE (p:CodePath {name: $path_name})
                ON CREATE SET p.path = $path_str
                SET p.exists_at_head = false,
                    p.replaced_by = CASE WHEN $replaced_path <> '' THEN $replaced_path ELSE coalesce(p.replaced_by, '') END
                MERGE (c)-[tp:TOUCHED_PATH]->(p)
                SET tp.change_kind = $change_kind,
                    tp.new_path = $replaced_path
                """,
                {
                    "commit_name": commit_name,
                    "path_name": resolved_path_name,
                    "path_str": del_path,
                    "replaced_path": replaced_path,
                    "change_kind": change_kind,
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
    for old_v, new_v in effective_renames:
        query_parts.extend([old_v, new_v, "config var rename env timeout rotation"])
    for del_p in effective_deletes:
        query_parts.extend([del_p, "deleted path missing module"])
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

    result: dict[str, Any] = {
        "service": service,
        "service_tier": service_tier,
        "service_owner": service_owner,
        "proposed_change": {
            "rename_var": list(effective_renames[0]) if effective_renames else None,
            "rename_vars": [list(pair) for pair in effective_renames],
            "delete_path": effective_deletes[0] if effective_deletes else None,
            "delete_paths": effective_deletes,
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
    if diff_meta is not None:
        result["diff_resolution"] = diff_meta
    return result
