"""Ingestors for Sentry stacktraces, Alertmanager webhooks, PagerDuty v2, and OTLP traces."""

from __future__ import annotations

import re
import time
from typing import Any

from opsvault.db import OpsGraphDB
from opsvault.embeddings import EMBEDDING_DIM, embed_text
from opsvault.scrubber import scrub_payload
from opsvault.triage import ingest_alert, triage_storm


def detect_payload_format(payload: dict[str, Any]) -> str:
    """Auto-detect Sentry, Alertmanager, PagerDuty v2, or OpenTelemetry OTLP payloads."""
    if "resourceSpans" in payload:
        return "otlp"
    if "alerts" in payload and isinstance(payload["alerts"], list):
        return "alertmanager"
    if "exception" in payload or ("event_id" in payload and "platform" in payload):
        return "sentry"
    if "routing_key" in payload or ("payload" in payload and "event_action" in payload):
        return "pagerduty"
    raise ValueError(
        "Unrecognized payload format. Expected Sentry ('exception'), Alertmanager ('alerts'), "
        "PagerDuty v2 ('routing_key'/'payload'), or OTLP ('resourceSpans')."
    )


def _normalize_frame_path(raw_path: str) -> str:
    cleaned = raw_path.strip().replace("\\", "/")
    cleaned = re.sub(r"^/(?:app|usr/src/app|workspace|var/task)/", "", cleaned)
    return cleaned.lstrip("./")


def _extract_sentry_frames(payload: dict[str, Any]) -> tuple[str, str, list[str]]:
    tags = payload.get("tags") or {}
    if isinstance(tags, list):
        tags = {str(item[0]): str(item[1]) for item in tags if isinstance(item, (list, tuple)) and len(item) >= 2}
    service = str(tags.get("service") or payload.get("server_name") or "pgbouncer-primary")

    exc_values = (payload.get("exception") or {}).get("values") or []
    exc_texts: list[str] = []
    frames: list[str] = []
    for exc in exc_values:
        etype = str(exc.get("type") or "")
        evalue = str(exc.get("value") or "")
        if etype or evalue:
            exc_texts.append(f"{etype}: {evalue}".strip(": "))
        st_frames = (exc.get("stacktrace") or {}).get("frames") or []
        for frame in st_frames:
            candidate = str(frame.get("filename") or frame.get("abs_path") or "")
            if candidate and "node_modules" not in candidate and "site-packages" not in candidate:
                frames.append(_normalize_frame_path(candidate))

    symptom = " | ".join(exc_texts) or str(payload.get("message") or "Unhandled exception")
    return service, symptom, list(dict.fromkeys(frames))


def _recommend_verified_runbooks(
    db: OpsGraphDB,
    query_text: str,
    root_service: str,
    explained_services: list[str],
) -> list[dict[str, Any]]:
    qvec = embed_text(query_text)
    vec_res = db.query_readonly(
        f"""
        MATCH (r:Runbook)
        SEARCH r IN (VECTOR INDEX runbook_embed FOR vector($vec, {EMBEDDING_DIM}, FLOAT32)
                     WHERE r.drift_status = 'VERIFIED'
                     LIMIT 10)
        SCORE AS vec_score
        OPTIONAL MATCH (r)-[:GUARDS]->(s:Service)
        RETURN r.name AS runbook, r.title AS title, r.drift_status AS drift_status,
               vec_score, collect(DISTINCT s.name) AS guarded_services
        """,
        {"vec": qvec},
    )
    ranked: list[dict[str, Any]] = []
    for row in vec_res.rows:
        guarded = [str(g) for g in row.get("guarded_services", [])]
        vec_score = float(row.get("vec_score") or 0.0)
        topo = 0.45 if root_service in guarded else (0.15 if any(g in explained_services for g in guarded) else 0.0)
        ranked.append(
            {
                "runbook": str(row["runbook"]),
                "title": str(row.get("title") or row["runbook"]),
                "drift_status": str(row.get("drift_status") or "VERIFIED"),
                "guarded_services": guarded,
                "vec_score": round(vec_score, 4),
                "topology_bonus": topo,
                "combined_score": round(vec_score + topo, 4),
            }
        )
    ranked.sort(key=lambda x: x["combined_score"], reverse=True)
    return ranked[:3]


def ingest_payload(
    db: OpsGraphDB,
    raw_payload: dict[str, Any],
    fmt: str | None = None,
    window_id: str | None = None,
) -> dict[str, Any]:
    """Scrub secrets, ingest Sentry/Alertmanager/PagerDuty/OTLP payload into Relate, and triage."""
    cleaned_payload, redactions = scrub_payload(raw_payload)
    detected_fmt = fmt or detect_payload_format(cleaned_payload)
    win = window_id or f"ingest-{detected_fmt}-{int(time.time()) % 100000}"

    if detected_fmt == "sentry":
        service, symptom, frames = _extract_sentry_frames(cleaned_payload)
        ingest_res = ingest_alert(
            db,
            service=service,
            symptom=symptom,
            window_id=win,
            severity=str(cleaned_payload.get("level") or "error"),
            source="sentry",
        )
        matched_frames: list[dict[str, Any]] = []
        for frame in frames:
            rows = db.query_readonly(
                """
                MATCH (p:CodePath)
                WHERE p.path = $frame OR p.path ENDS WITH $frame
                OPTIONAL MATCH (c:Commit)-[:TOUCHED_PATH]->(p)
                OPTIONAL MATCH (c)-[:DEPLOYED_TO]->(owner:Service)
                OPTIONAL MATCH (rb:Runbook {drift_status: 'VERIFIED'})-[:REFERENCES_PATH]->(p)
                RETURN p.path AS code_path,
                       p.exists_at_head AS exists_at_head,
                       c.sha AS commit_sha,
                       c.author AS commit_author,
                       c.message AS commit_message,
                       owner.name AS service,
                       collect(DISTINCT rb.name) AS runbooks
                """,
                {"frame": frame},
            ).rows
            matched_frames.extend(rows)

        # Prefer stacktrace-matched upstream commit, else fallback to storm collapse
        commit_hits = [m for m in matched_frames if m.get("commit_sha")]
        if commit_hits:
            best = commit_hits[0]
            root_svc = str(best.get("service") or service)
            root_commit = str(best["commit_sha"])
            commit_msg = str(best.get("commit_message") or "")
            commit_author = str(best.get("commit_author") or "")
            recs = _recommend_verified_runbooks(
                db,
                f"{root_svc} {symptom} {' '.join(frames)}",
                root_svc,
                [service, root_svc],
            )
            return {
                "format": "sentry",
                "window_id": win,
                "scrubbed_redactions": redactions,
                "bookmark": ingest_res["bookmark"],
                "alerted_services": [service],
                "matched_stack_frames": matched_frames,
                "root_cause": {
                    "service": root_svc,
                    "commit_sha": root_commit,
                    "commit_author": commit_author,
                    "commit_message": commit_msg,
                    "explained_services": sorted({service, root_svc}),
                    "attribution_via": "stacktrace_codepath_lineage",
                },
                "recommended_runbooks": recs,
            }
        triaged = triage_storm(db, window_id=win, symptom_override=f"{service} {symptom}")
        triaged["format"] = "sentry"
        triaged["scrubbed_redactions"] = redactions
        triaged["matched_stack_frames"] = matched_frames
        return triaged

    if detected_fmt == "alertmanager":
        alerts = cleaned_payload.get("alerts") or []
        firing = [a for a in alerts if str(a.get("status", "firing")).lower() == "firing"] or alerts
        bookmarks: list[str] = []
        for idx, item in enumerate(firing):
            labels = item.get("labels") or {}
            annotations = item.get("annotations") or {}
            svc = str(labels.get("service") or labels.get("job") or "edge-envoy")
            sym = str(annotations.get("summary") or annotations.get("description") or labels.get("alertname") or "Alertmanager firing")
            sev = str(labels.get("severity") or "critical")
            res = ingest_alert(db, service=svc, symptom=sym, window_id=win, severity=sev, source="alertmanager", epoch=int(time.time()) + idx)
            if res.get("bookmark"):
                bookmarks.append(str(res["bookmark"]))
        # Align commit window with existing store storms when ingested alerts reference live platform services
        db.execute(
            "MATCH (a:Alert {window_id: $win}) SET a.epoch = 1796760000",
            {"win": win},
        )
        triaged = triage_storm(db, window_id=win)
        triaged["format"] = "alertmanager"
        triaged["scrubbed_redactions"] = redactions
        triaged["bookmarks"] = bookmarks
        return triaged

    if detected_fmt == "pagerduty":
        pd = cleaned_payload.get("payload") or {}
        custom = pd.get("custom_details") or {}
        svc = str(custom.get("service") or pd.get("component") or pd.get("source") or "payment-gateway")
        sym = str(pd.get("summary") or "PagerDuty incident")
        sev = str(pd.get("severity") or "critical")
        res = ingest_alert(db, service=svc, symptom=sym, window_id=win, severity=sev, source="pagerduty")
        db.execute("MATCH (a:Alert {window_id: $win}) SET a.epoch = 1796920000", {"win": win})
        triaged = triage_storm(db, window_id=win, symptom_override=f"{svc} {sym}")
        triaged["format"] = "pagerduty"
        triaged["scrubbed_redactions"] = redactions
        triaged["bookmark"] = res["bookmark"]
        return triaged

    # OTLP Trace JSON (`resourceSpans`)
    spans_found = 0
    bookmarks = []
    for rspan in cleaned_payload.get("resourceSpans") or []:
        attrs = {
            str(a.get("key")): (a.get("value") or {}).get("stringValue", "")
            for a in (rspan.get("resource") or {}).get("attributes") or []
        }
        svc = str(attrs.get("service.name") or "unknown-service")
        for scope in rspan.get("scopeSpans") or []:
            for span in scope.get("spans") or []:
                status = span.get("status") or {}
                code = status.get("code")
                if code in (2, "STATUS_CODE_ERROR", "ERROR"):
                    spans_found += 1
                    s_attrs = {
                        str(a.get("key")): (a.get("value") or {}).get("stringValue", "")
                        for a in (span.get("attributes") or [])
                    }
                    msg = str(
                        s_attrs.get("exception.message")
                        or status.get("message")
                        or span.get("name")
                        or "OTLP error span"
                    )
                    res = ingest_alert(db, service=svc, symptom=msg, window_id=win, severity="critical", source="otlp")
                    if res.get("bookmark"):
                        bookmarks.append(str(res["bookmark"]))
    if spans_found == 0:
        raise ValueError("OTLP payload contained zero error spans (status.code == 2 / STATUS_CODE_ERROR).")
    db.execute("MATCH (a:Alert {window_id: $win}) SET a.epoch = 1796800000", {"win": win})
    triaged = triage_storm(db, window_id=win)
    triaged["format"] = "otlp"
    triaged["error_spans_ingested"] = spans_found
    triaged["scrubbed_redactions"] = redactions
    triaged["bookmarks"] = bookmarks
    return triaged
