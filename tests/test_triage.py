"""Tests for secret scrubbing, alert deduplication, storm collapse, and drift quarantine."""

from __future__ import annotations

import shutil
from pathlib import Path

from opsvault.db import OpsGraphDB
from opsvault.scrubber import scrub_text
from opsvault.triage import ingest_alert, triage_storm


def test_pre_wal_secret_scrubbing() -> None:
    raw = (
        "postgres://admin:supersecret@db.internal:5432/prod failed with "
        "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig for alice@company.com"
    )
    cleaned, count = scrub_text(raw)
    assert count >= 3
    assert "supersecret" not in cleaned
    assert "eyJhbGciOiJIUzI1NiJ9" not in cleaned
    assert "alice@company.com" not in cleaned


def test_all_10_storms_collapse_to_exact_root_and_quarantine_drift() -> None:
    expected = {
        "storm-01": ("pgbouncer-primary", "rb-pgbouncer-pool-saturation-v2"),
        "storm-02": ("jwks-rotator", "rb-jwks-rotation-cache-v2"),
        "storm-03": ("session-redis", "rb-redis-cluster-timeout-v2"),
        "storm-04": ("kafka-event-bus", "rb-kafka-consumer-rebalance-v2"),
        "storm-05": ("orders-postgres", "rb-postgres-wal-checkpoint-v2"),
        "storm-06": ("edge-envoy", "rb-envoy-circuit-breaker-v2"),
        "storm-07": ("outbox-relay", "rb-outbox-debezium-slot-v2"),
        "storm-08": ("risk-ml-scorer", "rb-risk-scorer-cpu-throttle-v2"),
        "storm-09": ("otel-collector", "rb-otel-oom-cardinality-v2"),
        "storm-10": ("ledger-writer", "rb-ledger-migration-lock-v2"),
    }
    with OpsGraphDB("data/opsvault.rl", read_only=True) as db:
        for wid, (exp_svc, exp_rb) in expected.items():
            res = triage_storm(db, wid)
            assert res["root_cause"]["service"] == exp_svc
            assert res["recommended_runbooks"][0]["runbook"] == exp_rb
            assert res["recommended_runbooks"][0]["drift_status"] == "VERIFIED"


def test_alert_coalescing_on_copied_store(tmp_path: Path) -> None:
    copy_rl = tmp_path / "copy.rl"
    shutil.copy2("data/opsvault.rl", copy_rl)
    with OpsGraphDB(copy_rl) as db:
        first = ingest_alert(
            db,
            service="checkout-orchestrator",
            symptom="DSN postgres://u:pass123@pg:5432/app timeout",
            window_id="storm-test",
        )
        second = ingest_alert(
            db,
            service="checkout-orchestrator",
            symptom="DSN postgres://u:otherpass@pg:5432/app timeout",
            window_id="storm-test",
        )
        assert first["scrubbed_redactions"] == 1
        assert second["occurrence_count"] == 2
        assert second["bookmark"].startswith("relate:")
