"""Reproducible 120-case A/B benchmark comparing Flat Vector RAG, Lexical FTS, and OpsVault Graph+Hybrid."""

from __future__ import annotations

import argparse
import json
import re
import statistics
import time
from pathlib import Path
from typing import Any

from opsvault.db import OpsGraphDB
from opsvault.embeddings import EMBEDDING_DIM, embed_text
from opsvault.triage import triage_storm

ROOT = Path(__file__).resolve().parent.parent
BENCH_CASES_PATH = ROOT / "data" / "benchmark_cases.json"
EVIDENCE_PATH = ROOT / "docs" / "EVIDENCE.md"


def _percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((p / 100.0) * (len(ordered) - 1)))))
    return round(ordered[idx], 3)


def _eval_flat_vector(db: OpsGraphDB, case: dict[str, Any]) -> dict[str, Any]:
    t0 = time.perf_counter()
    vec = embed_text(case["query"])
    res = db.query_readonly(
        f"""
        MATCH (r:Runbook)
        SEARCH r IN (VECTOR INDEX runbook_embed FOR vector($vec, {EMBEDDING_DIM}, FLOAT32) LIMIT 1)
        SCORE AS score
        OPTIONAL MATCH (r)-[:GUARDS]->(s:Service)
        RETURN r.name AS runbook, r.drift_status AS drift_status, head(collect(s.name)) AS service
        """,
        {"vec": vec},
    )
    row = res.rows[0] if res.rows else {}
    predicted_svc = str(row.get("service") or "")
    if case["kind"] == "alert_storm":
        storm_row = db.query_readonly(
            """
            MATCH (a:Alert {window_id: $win})-[:FIRED_ON]->(s:Service)
            RETURN s.name AS service
            ORDER BY a.occurrence_count DESC
            LIMIT 1
            """,
            {"win": case["window_id"]},
        ).rows
        if storm_row:
            predicted_svc = str(storm_row[0]["service"])

    ms = (time.perf_counter() - t0) * 1000.0
    return {
        "service": predicted_svc,
        "runbook": str(row.get("runbook") or ""),
        "drift_status": str(row.get("drift_status") or "UNKNOWN"),
        "ms": ms,
    }


def _eval_lexical_fts(db: OpsGraphDB, case: dict[str, Any]) -> dict[str, Any]:
    t0 = time.perf_counter()
    tokens = list(dict.fromkeys(re.findall(r"[A-Za-z0-9_]{3,}", case["query"])))[:12]
    q = " ".join(tokens) or "timeout"
    res = db.query_readonly(
        """
        MATCH (r:Runbook)
        SEARCH r IN (FULLTEXT INDEX runbook_fts FOR $q LIMIT 1)
        SCORE AS score
        OPTIONAL MATCH (r)-[:GUARDS]->(s:Service)
        RETURN r.name AS runbook, r.drift_status AS drift_status, head(collect(s.name)) AS service
        """,
        {"q": q},
    )
    row = res.rows[0] if res.rows else {}
    predicted_svc = str(row.get("service") or "")
    if case["kind"] == "alert_storm":
        storm_row = db.query_readonly(
            """
            MATCH (a:Alert {window_id: $win})-[:FIRED_ON]->(s:Service)
            RETURN s.name AS service
            ORDER BY a.occurrence_count DESC
            LIMIT 1
            """,
            {"win": case["window_id"]},
        ).rows
        if storm_row:
            predicted_svc = str(storm_row[0]["service"])
    ms = (time.perf_counter() - t0) * 1000.0
    return {
        "service": predicted_svc,
        "runbook": str(row.get("runbook") or ""),
        "drift_status": str(row.get("drift_status") or "UNKNOWN"),
        "ms": ms,
    }


def _eval_opsvault(db: OpsGraphDB, case: dict[str, Any]) -> dict[str, Any]:
    t0 = time.perf_counter()
    if case["kind"] == "alert_storm":
        triaged = triage_storm(db, window_id=case["window_id"])
        top = triaged["recommended_runbooks"][0] if triaged["recommended_runbooks"] else {}
        ms = (time.perf_counter() - t0) * 1000.0
        return {
            "service": triaged["root_cause"]["service"],
            "runbook": str(top.get("runbook") or ""),
            "drift_status": str(top.get("drift_status") or "VERIFIED"),
            "ms": ms,
        }

    svc_hint = str(case.get("service_hint") or "")
    frame_path = str(case.get("frame_path") or "")

    # Stacktrace CodePath resolution if frame_path is present
    if frame_path and not svc_hint:
        fp_rows = db.query_readonly(
            """
            MATCH (p:CodePath {path: $fp})<-[:REFERENCES_PATH]-(r:Runbook {drift_status: 'VERIFIED'})-[:GUARDS]->(s:Service)
            RETURN s.name AS service LIMIT 1
            """,
            {"fp": frame_path},
        ).rows
        if fp_rows:
            svc_hint = str(fp_rows[0]["service"])

    vec = embed_text(case["query"])
    vec_res = db.query_readonly(
        f"""
        MATCH (r:Runbook)
        SEARCH r IN (VECTOR INDEX runbook_embed FOR vector($vec, {EMBEDDING_DIM}, FLOAT32)
                     WHERE r.drift_status = 'VERIFIED'
                     LIMIT 15)
        SCORE AS vec_score
        OPTIONAL MATCH (r)-[:GUARDS]->(s:Service)
        RETURN r.name AS runbook, r.drift_status AS drift_status, vec_score, collect(DISTINCT s.name) AS services
        """,
        {"vec": vec},
    )
    tokens = list(dict.fromkeys(re.findall(r"[A-Za-z0-9_]{3,}", case["query"])))[:12]
    fts_scores: dict[str, float] = {}
    if tokens:
        fts_res = db.query_readonly(
            """
            MATCH (r:Runbook)
            SEARCH r IN (FULLTEXT INDEX runbook_fts FOR $q LIMIT 10)
            SCORE AS fts_score
            RETURN r.name AS runbook, fts_score
            """,
            {"q": " ".join(tokens)},
        )
        fts_scores = {str(r["runbook"]): float(r["fts_score"] or 0.0) for r in fts_res.rows}

    best: dict[str, Any] = {}
    best_score = -1.0
    for row in vec_res.rows:
        name = str(row["runbook"])
        svcs = [str(s) for s in row.get("services", [])]
        topo = 0.45 if svc_hint and svc_hint in svcs else 0.0
        score = float(row.get("vec_score") or 0.0) + min(0.25, 0.25 * fts_scores.get(name, 0.0)) + topo
        if score > best_score:
            best_score = score
            best = {
                "service": svcs[0] if svcs else svc_hint,
                "runbook": name,
                "drift_status": str(row.get("drift_status") or "VERIFIED"),
            }
    ms = (time.perf_counter() - t0) * 1000.0
    best["ms"] = ms
    return best


def run_benchmark(database: str = "data/opsvault.rl") -> dict[str, Any]:
    cases: list[dict[str, Any]] = json.loads(BENCH_CASES_PATH.read_text(encoding="utf-8"))
    methods = {
        "Flat Vector RAG (Unfiltered)": _eval_flat_vector,
        "Lexical Full-Text (Unfiltered)": _eval_lexical_fts,
        "OpsVault (Relate 1.6 Hybrid + Graph)": _eval_opsvault,
    }

    # Pre-initialize map keyed by case_id so EVERY strategy populates cleanly (fixes blank cell bug)
    per_case_map: dict[str, dict[str, Any]] = {c["case_id"]: {"case": c} for c in cases}
    summary: dict[str, dict[str, Any]] = {}
    per_category: dict[str, dict[str, dict[str, Any]]] = {}

    with OpsGraphDB(database, read_only=True) as db:
        for method_name, fn in methods.items():
            svc_ok = 0
            rb_ok = 0
            drifted_hits = 0
            latencies: list[float] = []
            cat_stats: dict[str, dict[str, int]] = {}

            for case in cases:
                kind = str(case["kind"])
                st = cat_stats.setdefault(kind, {"total": 0, "svc_ok": 0, "rb_ok": 0, "drifted": 0})
                st["total"] += 1

                pred = fn(db, case)
                latencies.append(pred["ms"])
                if pred["service"] == case["expected_root_service"]:
                    svc_ok += 1
                    st["svc_ok"] += 1
                if pred["runbook"] == case["expected_runbook"]:
                    rb_ok += 1
                    st["rb_ok"] += 1
                if pred["drift_status"] == "DRIFTED":
                    drifted_hits += 1
                    st["drifted"] += 1

                per_case_map[case["case_id"]][method_name] = pred

            n = len(cases)
            summary[method_name] = {
                "cases": n,
                "root_cause_accuracy_pct": round(100.0 * svc_ok / n, 1),
                "verified_runbook_precision_at_1_pct": round(100.0 * rb_ok / n, 1),
                "drifted_runbook_poison_rate_pct": round(100.0 * drifted_hits / n, 1),
                "median_ms": round(statistics.median(latencies), 2),
                "p95_ms": _percentile(latencies, 95),
            }
            for kind, st in cat_stats.items():
                per_category.setdefault(kind, {})[method_name] = {
                    "total": st["total"],
                    "svc_pct": round(100.0 * st["svc_ok"] / st["total"], 1),
                    "rb_pct": round(100.0 * st["rb_ok"] / st["total"], 1),
                    "drifted_pct": round(100.0 * st["drifted"] / st["total"], 1),
                }

    return {
        "summary": summary,
        "per_category": per_category,
        "cases_evaluated": len(cases),
        "details": list(per_case_map.values()),
    }


def write_evidence_doc(report: dict[str, Any]) -> None:
    ov_key = "OpsVault (Relate 1.6 Hybrid + Graph)"
    fv_key = "Flat Vector RAG (Unfiltered)"
    lx_key = "Lexical Full-Text (Unfiltered)"

    lines = [
        "# Reproducible Evaluation Evidence",
        "",
        f"Evaluated **{report['cases_evaluated']} held-out outage cases** (`30` alert storms, `30` drifted-runbook traps, `30` stacktrace/trace cases, `30` adversarial ambiguous cases) directly against `data/opsvault.rl` using `relate-db==1.6.0` with zero external API keys.",
        "",
        "## Reproduce locally",
        "",
        "```bash",
        ".venv/bin/python scripts/benchmark.py",
        "```",
        "",
        "## Overall A/B Comparison (120 Cases)",
        "",
        "| Strategy | Root-Cause Service Accuracy | Verified Runbook Precision@1 | Drifted Runbook Poison Rate | Median Latency | p95 Latency |",
        "| :--- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for name, m in report["summary"].items():
        lines.append(
            f"| **{name}** | {m['root_cause_accuracy_pct']}% | {m['verified_runbook_precision_at_1_pct']}% | "
            f"{m['drifted_runbook_poison_rate_pct']}% | {m['median_ms']} ms | {m['p95_ms']} ms |"
        )

    lines.extend([
        "",
        "## Breakdown by Difficulty Tier (30 Cases Each)",
        "",
        "| Category | Flat Vector (P@1 / Poison) | Lexical FTS (P@1 / Poison) | OpsVault Relate (P@1 / Poison) |",
        "| :--- | ---: | ---: | ---: |",
    ])
    for kind, data in report["per_category"].items():
        fv = data[fv_key]
        lx = data[lx_key]
        ov = data[ov_key]
        lines.append(
            f"| `{kind}` | {fv['rb_pct']}% / {fv['drifted_pct']}% | "
            f"{lx['rb_pct']}% / {lx['drifted_pct']}% | **{ov['rb_pct']}% / {ov['drifted_pct']}%** |"
        )

    lines.extend([
        "",
        "## Per-Case Trace (10 Primary Multi-Service Alert Storms)",
        "",
        "| Case | Expected Root | OpsVault Root | Flat Vector Pick | Lexical FTS Pick | OpsVault Pick |",
        "| :--- | :--- | :--- | :--- | :--- | :--- |",
    ])
    for item in report["details"][:10]:
        c = item["case"]
        ov = item[ov_key]
        fv = item[fv_key]
        lx = item[lx_key]
        lines.append(
            f"| `{c['case_id']}` | `{c['expected_root_service']}` | `{ov['service']}` | "
            f"`{fv['runbook']}` ({fv['drift_status']}) | `{lx['runbook']}` ({lx['drift_status']}) | "
            f"`{ov['runbook']}` ({ov['drift_status']}) |"
        )

    total_cases = report["cases_evaluated"]
    fv_total_drifted = sum(1 for item in report["details"] if item[fv_key]["drift_status"] == "DRIFTED")
    lx_total_drifted = sum(1 for item in report["details"] if item[lx_key]["drift_status"] == "DRIFTED")
    ov_total_drifted = sum(1 for item in report["details"] if item[ov_key]["drift_status"] == "DRIFTED")
    fv_summary_pct = report["summary"][fv_key]["drifted_runbook_poison_rate_pct"]
    lx_summary_pct = report["summary"][lx_key]["drifted_runbook_poison_rate_pct"]
    ov_summary_pct = report["summary"][ov_key]["drifted_runbook_poison_rate_pct"]

    lines.extend([
        "",
        f"## Zero-Drift Safety Invariant ({total_cases} / {total_cases} Cases)",
        "",
        "Pre-filtered `VECTOR INDEX runbook_embed ... WHERE r.drift_status = 'VERIFIED'` enforces "
        f"**`{ov_total_drifted} / {total_cases} ({ov_summary_pct}%)` drifted-runbook executions** across all four operational categories, "
        "preventing stale remediation commands from displacing verified runbooks inside the ANN scan itself — compared to "
        f"**`{fv_total_drifted} / {total_cases} ({fv_summary_pct}%)`** for unfiltered Flat Vector RAG and "
        f"**`{lx_total_drifted} / {total_cases} ({lx_summary_pct}%)`** for unfiltered Lexical FTS:",
        "",
        "| Category (30 Cases Each) | Flat Vector RAG Drifted Picks | Lexical FTS Drifted Picks | OpsVault Relate Drifted Picks |",
        "| :--- | ---: | ---: | ---: |",
    ])
    for kind, data in report["per_category"].items():
        cat_items = [item for item in report["details"] if item["case"]["kind"] == kind]
        cat_total = len(cat_items)
        fv_d = sum(1 for item in cat_items if item[fv_key]["drift_status"] == "DRIFTED")
        lx_d = sum(1 for item in cat_items if item[lx_key]["drift_status"] == "DRIFTED")
        ov_d = sum(1 for item in cat_items if item[ov_key]["drift_status"] == "DRIFTED")
        lines.append(
            f"| `{kind}` | {fv_d} / {cat_total} ({data[fv_key]['drifted_pct']}%) | "
            f"{lx_d} / {cat_total} ({data[lx_key]['drifted_pct']}%) | "
            f"**{ov_d} / {cat_total} ({data[ov_key]['drifted_pct']}%)** |"
        )
    lines.append(
        f"| **Total ({total_cases} Cases)** | **{fv_total_drifted} / {total_cases} ({fv_summary_pct}%)** | "
        f"**{lx_total_drifted} / {total_cases} ({lx_summary_pct}%)** | "
        f"**{ov_total_drifted} / {total_cases} ({ov_summary_pct}%)** |"
    )

    EVIDENCE_PATH.parent.mkdir(parents=True, exist_ok=True)
    EVIDENCE_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run OpsVault 120-case offline Relate A/B benchmark.")
    parser.add_argument(
        "--write-evidence",
        action="store_true",
        help="Rewrite docs/EVIDENCE.md with the latest local benchmark table.",
    )
    args = parser.parse_args()
    result = run_benchmark()
    if args.write_evidence:
        write_evidence_doc(result)
    print(json.dumps({"summary": result["summary"], "per_category": result["per_category"]}, indent=2))


if __name__ == "__main__":
    main()
