"""Alert storm causal collapse and pre-filtered hybrid Relate runbook triage."""

from __future__ import annotations

import hashlib
import re
import time
from typing import Any

from opsvault.db import OpsGraphDB
from opsvault.embeddings import EMBEDDING_DIM, cosine_similarity, embed_text
from opsvault.scrubber import scrub_text


def ingest_alert(
    db: OpsGraphDB,
    service: str,
    symptom: str,
    window_id: str,
    severity: str = "critical",
    source: str = "pagerduty",
    epoch: int | None = None,
) -> dict[str, Any]:
    """Scrub secrets and coalesce duplicate storm alerts inside Relate."""
    cleaned_symptom, redactions = scrub_text(symptom)
    norm = " ".join(cleaned_symptom.lower().split())
    fingerprint = hashlib.sha256(f"{window_id}:{service}:{norm}".encode("utf-8")).hexdigest()[:16]
    alert_name = f"alert-{window_id}-{service}-{fingerprint[:6]}"
    ts_epoch = epoch if epoch is not None else int(time.time())

    result = db.commit_transaction(
        statements=[
            (
                """
                MERGE (s:Service {name: $service})
                MERGE (a:Alert {fingerprint: $fingerprint})
                ON CREATE SET
                    a.name = $alert_name,
                    a.window_id = $window_id,
                    a.symptom = $symptom,
                    a.severity = $severity,
                    a.source = $source,
                    a.epoch = $epoch,
                    a.occurrence_count = 1
                ON MATCH SET
                    a.occurrence_count = coalesce(a.occurrence_count, 1) + 1,
                    a.epoch = $epoch
                MERGE (a)-[:FIRED_ON]->(s)
                """,
                {
                    "service": service,
                    "fingerprint": fingerprint,
                    "alert_name": alert_name,
                    "window_id": window_id,
                    "symptom": cleaned_symptom,
                    "severity": severity,
                    "source": source,
                    "epoch": ts_epoch,
                },
            )
        ],
        verify_cypher=(
            "MATCH (a:Alert {fingerprint: $fp}) "
            "RETURN a.name AS name, a.occurrence_count AS occurrence_count, a.symptom AS symptom"
        ),
        verify_params={"fp": fingerprint},
    )
    row = (result.get("verified") or [{}])[0]
    return {
        "alert_name": row.get("name", alert_name),
        "fingerprint": fingerprint,
        "service": service,
        "window_id": window_id,
        "occurrence_count": row.get("occurrence_count", 1),
        "scrubbed_redactions": redactions,
        "bookmark": result["bookmark"],
    }


def _has_index(db: OpsGraphDB, index_name: str) -> bool:
    try:
        res = db.query_readonly(
            "SHOW INDEXES YIELD name WHERE name = $name RETURN count(*) AS cnt",
            {"name": index_name},
        )
        return bool(res.rows and int(res.rows[0].get("cnt", 0)) > 0)
    except Exception:
        return False


def triage_storm(
    db: OpsGraphDB,
    window_id: str,
    symptom_override: str | None = None,
) -> dict[str, Any]:
    """Collapse cascading downstream alerts onto upstream root commits and retrieve safe runbooks."""
    t0 = time.perf_counter()
    alerts_res = db.query_readonly(
        """
        MATCH (a:Alert {window_id: $win})-[:FIRED_ON]->(s:Service)
        RETURN a.name AS name,
               s.name AS service,
               a.symptom AS symptom,
               a.severity AS severity,
               coalesce(a.occurrence_count, 1) AS occurrence_count,
               coalesce(a.epoch, 0) AS epoch
        ORDER BY occurrence_count DESC, service
        """,
        {"win": window_id},
    )
    alerts = alerts_res.rows
    if not alerts:
        raise ValueError(f"No alerts found for storm window '{window_id}'.")

    alerted_services = sorted({str(a["service"]) for a in alerts})
    total_alerts = sum(int(a["occurrence_count"]) for a in alerts)
    max_alert_epoch = max(int(a["epoch"]) for a in alerts)

    # Cypher 25 quantified path pattern collapses downstream symptom alerts onto
    # candidate upstream root services with recent deploy commits:
    # - Backend/data failures propagate upward against DEPENDS_ON: (sym)-[:DEPENDS_ON]->*(root)
    # - Edge-ingress failures propagate downward from edge gateway: (root {tier:'edge'})-[:DEPENDS_ON]->*(sym)
    causal_res = db.query_readonly(
        """
        MATCH (a:Alert {window_id: $win})-[:FIRED_ON]->(sym:Service)
        MATCH (c:Commit)-[:DEPLOYED_TO]->(root:Service)
        WHERE c.epoch <= $max_epoch AND c.epoch >= $min_epoch
          AND (
              EXISTS { MATCH (sym)-[:DEPENDS_ON]->*(root) }
              OR (root.tier = 'edge' AND EXISTS { MATCH (root)-[:DEPENDS_ON]->*(sym) })
          )
        OPTIONAL MATCH (c)-[:CHANGED_VAR]->(cv:ConfigVar)
        OPTIONAL MATCH (c)-[tp:TOUCHED_PATH]->(cp:CodePath)
        WITH root, c,
             collect(DISTINCT sym.name) AS explained_services,
             sum(DISTINCT coalesce(a.occurrence_count, 1)) AS explained_occurrences,
             count(DISTINCT cv) + count(DISTINCT cp) AS change_signals,
             CASE WHEN EXISTS { MATCH (:Alert {window_id: $win})-[:FIRED_ON]->(root) } THEN 1 ELSE 0 END AS root_alerted
        RETURN root.name AS root_service,
               root.tier AS root_tier,
               c.sha AS commit_sha,
               c.author AS commit_author,
               c.message AS commit_message,
               c.epoch AS commit_epoch,
               explained_services,
               explained_occurrences,
               size(explained_services) AS explained_service_count,
               change_signals,
               root_alerted
        ORDER BY explained_service_count DESC, root_alerted DESC, change_signals DESC, commit_epoch DESC
        LIMIT 5
        """,
        {
            "win": window_id,
            "max_epoch": max_alert_epoch,
            "min_epoch": max(0, max_alert_epoch - 3600),
        },
    )

    candidates = causal_res.rows
    if candidates:
        top = candidates[0]
        root_service = str(top["root_service"])
        root_commit = str(top["commit_sha"])
        commit_message = str(top["commit_message"] or "")
        commit_author = str(top["commit_author"] or "")
        explained_services = sorted(str(x) for x in top["explained_services"])
        explained_count = len(explained_services)
        depth_res = db.query_readonly(
            """
            MATCH (a:Alert {window_id: $win})-[:FIRED_ON]->(sym:Service)
            MATCH p = shortestPath((sym)-[:DEPENDS_ON*0..6]-(root:Service {name: $root}))
            RETURN max(length(p)) AS max_hop
            """,
            {"win": window_id, "root": root_service},
        )
        max_depth = int((depth_res.rows[0].get("max_hop") if depth_res.rows else 0) or 0)
    else:
        # Fallback if no deploy commit happened inside the 2h window
        fallback_svc = str(alerts[0]["service"])
        root_service = fallback_svc
        root_commit = "unknown"
        commit_message = "No recent deploy commit matched"
        commit_author = "unknown"
        explained_services = [fallback_svc]
        explained_count = 1
        max_depth = 0

    # Combine symptoms + root service context for dense retrieval
    combined_symptom = symptom_override or (
        f"{root_service} {commit_message} " + " ".join(str(a["symptom"]) for a in alerts[:4])
    )
    query_vec = embed_text(combined_symptom)

    has_vec_idx = _has_index(db, "runbook_embed")
    has_fts_idx = _has_index(db, "runbook_fts")

    # 1. Pre-filtered VECTOR INDEX search (quarantines DRIFTED runbooks inside the ANN scan)
    safe_candidates: list[dict[str, Any]] = []
    if has_vec_idx:
        vec_res = db.query_readonly(
            f"""
            MATCH (r:Runbook)
            SEARCH r IN (VECTOR INDEX runbook_embed FOR vector($vec, {EMBEDDING_DIM}, FLOAT32)
                         WHERE r.drift_status = 'VERIFIED'
                         LIMIT 12)
            SCORE AS vec_score
            OPTIONAL MATCH (r)-[:GUARDS]->(guarded:Service)
            RETURN r.name AS runbook,
                   r.title AS title,
                   r.drift_status AS drift_status,
                   r.severity AS severity,
                   vec_score,
                   collect(DISTINCT guarded.name) AS guarded_services
            """,
            {"vec": query_vec},
        )
        safe_candidates = vec_res.rows
    else:
        # Fallback if store hasn't created VECTOR INDEX yet (e.g., raw Markdown vault read)
        vec_res = db.query_readonly(
            f"""
            MATCH (r:Runbook)
            WHERE r.drift_status = 'VERIFIED' AND r.embedding IS NOT NULL
            WITH r, vector.similarity.cosine(r.embedding, vector($vec, {EMBEDDING_DIM}, FLOAT32)) AS vec_score
            ORDER BY vec_score DESC
            LIMIT 12
            OPTIONAL MATCH (r)-[:GUARDS]->(guarded:Service)
            RETURN r.name AS runbook,
                   r.title AS title,
                   r.drift_status AS drift_status,
                   r.severity AS severity,
                   vec_score,
                   collect(DISTINCT guarded.name) AS guarded_services
            """,
            {"vec": query_vec},
        )
        safe_candidates = vec_res.rows
        if not safe_candidates:
            # Raw Markdown ./vault stores omit precomputed vector properties on disk
            raw_res = db.query_readonly(
                """
                MATCH (r:Runbook)
                WHERE r.drift_status = 'VERIFIED'
                OPTIONAL MATCH (r)-[:GUARDS]->(guarded:Service)
                RETURN r.name AS runbook,
                       r.title AS title,
                       r.body AS body,
                       r.drift_status AS drift_status,
                       r.severity AS severity,
                       collect(DISTINCT guarded.name) AS guarded_services
                """
            )
            scored_rows: list[dict[str, Any]] = []
            for row in raw_res.rows:
                rb_text = f"{row.get('title') or ''} {row.get('body') or ''}"
                score = cosine_similarity(query_vec, embed_text(rb_text))
                scored_rows.append({**row, "vec_score": score})
            scored_rows.sort(key=lambda r: float(r["vec_score"]), reverse=True)
            safe_candidates = scored_rows[:12]

    # 2. Optional FULLTEXT keyword reinforcement (sanitize punctuation for Tantivy query parser)
    fts_scores: dict[str, float] = {}
    if has_fts_idx:
        raw_tokens = re.findall(r"[A-Za-z0-9_]{3,}", combined_symptom)
        dedup_tokens = list(dict.fromkeys(raw_tokens))[:14]
        terms = " ".join(dedup_tokens)
        if terms:
            fts_res = db.query_readonly(
                """
                MATCH (r:Runbook)
                SEARCH r IN (FULLTEXT INDEX runbook_fts FOR $q LIMIT 10)
                SCORE AS fts_score
                RETURN r.name AS runbook, fts_score
                """,
                {"q": terms},
            )
            fts_scores = {str(row["runbook"]): float(row["fts_score"] or 0.0) for row in fts_res.rows}

    # Topology-aware reranking over pre-filtered VERIFIED candidates
    ranked_safe: list[dict[str, Any]] = []
    for row in safe_candidates:
        name = str(row["runbook"])
        guarded = [str(g) for g in row.get("guarded_services", [])]
        vec_score = float(row.get("vec_score") or 0.0)
        fts_bonus = min(0.25, 0.25 * fts_scores.get(name, 0.0))
        topo_bonus = 0.45 if root_service in guarded else (0.15 if any(g in explained_services for g in guarded) else 0.0)
        total_score = round(vec_score + fts_bonus + topo_bonus, 4)
        ranked_safe.append(
            {
                "runbook": name,
                "title": str(row.get("title") or name),
                "drift_status": str(row.get("drift_status") or "VERIFIED"),
                "guarded_services": guarded,
                "vec_score": round(vec_score, 4),
                "fts_score": round(fts_scores.get(name, 0.0), 4),
                "topology_bonus": topo_bonus,
                "combined_score": total_score,
            }
        )
    ranked_safe.sort(key=lambda x: x["combined_score"], reverse=True)

    # 3. Contrast check: what would unfiltered Vector RAG have recommended (drifted or downstream trap)?
    quarantined: list[dict[str, Any]] = []
    if has_vec_idx:
        trap_res = db.query_readonly(
            f"""
            MATCH (r:Runbook)
            SEARCH r IN (VECTOR INDEX runbook_embed FOR vector($vec, {EMBEDDING_DIM}, FLOAT32)
                         WHERE r.drift_status = 'DRIFTED'
                         LIMIT 3)
            SCORE AS vec_score
            OPTIONAL MATCH (r)-[:GUARDS]->(s:Service)
            RETURN r.name AS runbook,
                   r.title AS title,
                   vec_score,
                   collect(DISTINCT s.name) AS guarded_services
            """,
            {"vec": query_vec},
        )
        for row in trap_res.rows:
            if float(row.get("vec_score") or 0.0) >= 0.55:
                quarantined.append(
                    {
                        "runbook": str(row["runbook"]),
                        "title": str(row.get("title") or row["runbook"]),
                        "vec_score": round(float(row["vec_score"]), 4),
                        "guarded_services": [str(g) for g in row.get("guarded_services", [])],
                        "reason": "Filtered out inside Relate VECTOR INDEX (drift_status = 'DRIFTED')",
                    }
                )

    elapsed_total_ms = (time.perf_counter() - t0) * 1000.0
    coverage = round(explained_count / max(1, len(alerted_services)), 4)

    return {
        "window_id": window_id,
        "alert_count": total_alerts,
        "alerted_service_count": len(alerted_services),
        "alerted_services": alerted_services,
        "root_cause": {
            "service": root_service,
            "commit_sha": root_commit,
            "commit_author": commit_author,
            "commit_message": commit_message,
            "explained_services": explained_services,
            "explained_service_count": explained_count,
            "storm_coverage_ratio": coverage,
            "max_cascade_hops": max_depth,
        },
        "recommended_runbooks": ranked_safe[:3],
        "quarantined_drifted_runbooks": quarantined,
        "total_latency_ms": round(elapsed_total_ms, 3),
    }
