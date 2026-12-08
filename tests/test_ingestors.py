"""Tests for Sentry, Alertmanager, PagerDuty v2, and OTLP payload ingestors."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from opsvault.db import OpsGraphDB
from opsvault.ingestors import ingest_payload

PAYLOADS_DIR = Path("examples/payloads")


def _isolated_db(tmp_path: Path) -> OpsGraphDB:
    copy_rl = tmp_path / "ingest.rl"
    shutil.copy2("data/opsvault.rl", copy_rl)
    return OpsGraphDB(copy_rl)


def test_ingest_sentry_scrubs_secrets_and_attributes_via_stack_frame(tmp_path: Path) -> None:
    raw = json.loads((PAYLOADS_DIR / "sentry_pg_pool_exception.json").read_text(encoding="utf-8"))
    with _isolated_db(tmp_path) as db:
        res = ingest_payload(db, raw)
    assert res["format"] == "sentry"
    assert res["scrubbed_redactions"] >= 2
    assert res["root_cause"]["service"] == "pgbouncer-primary"
    assert res["root_cause"]["commit_sha"] == "c8f41a2"
    assert res["root_cause"]["attribution_via"] == "stacktrace_codepath_lineage"
    assert res["recommended_runbooks"][0]["runbook"] == "rb-pgbouncer-pool-saturation-v2"


def test_ingest_alertmanager_webhook_collapses_auth_storm(tmp_path: Path) -> None:
    raw = json.loads((PAYLOADS_DIR / "alertmanager_auth_storm.json").read_text(encoding="utf-8"))
    with _isolated_db(tmp_path) as db:
        res = ingest_payload(db, raw)
    assert res["format"] == "alertmanager"
    assert res["root_cause"]["service"] == "jwks-rotator"
    assert res["recommended_runbooks"][0]["runbook"] == "rb-jwks-rotation-cache-v2"


def test_ingest_pagerduty_and_otlp_payloads(tmp_path: Path) -> None:
    pd_raw = json.loads((PAYLOADS_DIR / "pagerduty_ledger_lock.json").read_text(encoding="utf-8"))
    otlp_raw = json.loads((PAYLOADS_DIR / "otlp_kafka_rebalance_trace.json").read_text(encoding="utf-8"))
    with _isolated_db(tmp_path) as db:
        pd_res = ingest_payload(db, pd_raw)
        otlp_res = ingest_payload(db, otlp_raw)

    assert pd_res["format"] == "pagerduty"
    assert pd_res["root_cause"]["service"] == "ledger-writer"
    assert otlp_res["format"] == "otlp"
    assert otlp_res["error_spans_ingested"] == 3
    assert otlp_res["root_cause"]["service"] == "kafka-event-bus"
