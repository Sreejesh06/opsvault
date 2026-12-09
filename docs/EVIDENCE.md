# Reproducible Evaluation Evidence

Evaluated **120 held-out outage cases** (`30` alert storms, `30` drifted-runbook traps, `30` stacktrace/trace cases, `30` adversarial ambiguous cases) directly against `data/opsvault.rl` using `relate-db==1.6.0` with zero external API keys.

## Reproduce locally

```bash
.venv/bin/python scripts/benchmark.py
```

Pass `--write-evidence` to regenerate this report with timings from your local CPU. Accuracy, Precision@1, and drifted-runbook poison rates are deterministic; median and p95 latencies are hardware-dependent local in-process measurements on `data/opsvault.rl`.

## Overall A/B Comparison (120 Cases)

| Strategy | Root-Cause Service Accuracy | Verified Runbook Precision@1 | Drifted Runbook Poison Rate | Median Latency | p95 Latency |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Flat Vector RAG (Unfiltered)** | 72.5% | 50.0% | 33.3% | 0.74 ms | 1.472 ms |
| **Lexical Full-Text (Unfiltered)** | 75.0% | 54.2% | 35.8% | 0.32 ms | 0.727 ms |
| **OpsVault (Relate 1.6 Hybrid + Graph)** | **95.0%** | **93.3%** | **0.0%** | **1.22 ms** | **6.469 ms** |

## Breakdown by Difficulty Tier (30 Cases Each)

| Category | Flat Vector (P@1 / Poison) | Lexical FTS (P@1 / Poison) | OpsVault Relate (P@1 / Poison) |
| :--- | ---: | ---: | ---: |
| `alert_storm` | 16.7% / 40.0% | 23.3% / 46.7% | **100.0% / 0.0%** |
| `drifted_runbook_trap` | 16.7% / 83.3% | 10.0% / 90.0% | **100.0% / 0.0%** |
| `stacktrace_and_trace` | 90.0% / 6.7% | 100.0% / 0.0% | **96.7% / 0.0%** |
| `adversarial_ambiguous` | 76.7% / 3.3% | 83.3% / 6.7% | **76.7% / 0.0%** |

## Per-Case Trace (10 Primary Multi-Service Alert Storms)

| Case | Expected Root | OpsVault Root | Flat Vector Pick | Lexical FTS Pick | OpsVault Pick |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `bench-storm-01` | `pgbouncer-primary` | `pgbouncer-primary` | `rb-pgbouncer-pool-saturation-legacy` (DRIFTED) | `rb-pgbouncer-pool-saturation-v2` (VERIFIED) | `rb-pgbouncer-pool-saturation-v2` (VERIFIED) |
| `bench-storm-02` | `jwks-rotator` | `jwks-rotator` | `rb-redis-cluster-timeout-v1` (DRIFTED) | `rb-jwks-rotation-cache-v1` (DRIFTED) | `rb-jwks-rotation-cache-v2` (VERIFIED) |
| `bench-storm-03` | `session-redis` | `session-redis` | `rb-redis-cluster-timeout-v2` (VERIFIED) | `rb-redis-cluster-timeout-v2` (VERIFIED) | `rb-redis-cluster-timeout-v2` (VERIFIED) |
| `bench-storm-04` | `kafka-event-bus` | `kafka-event-bus` | `rb-metrics-aggregator-health-probe-19` (VERIFIED) | `rb-kafka-consumer-rebalance-v1` (DRIFTED) | `rb-kafka-consumer-rebalance-v2` (VERIFIED) |
| `bench-storm-05` | `orders-postgres` | `orders-postgres` | `rb-postgres-wal-checkpoint-v1` (DRIFTED) | `rb-postgres-wal-checkpoint-v1` (DRIFTED) | `rb-postgres-wal-checkpoint-v2` (VERIFIED) |
| `bench-storm-06` | `edge-envoy` | `edge-envoy` | `rb-invoice-renderer-health-probe-14` (VERIFIED) | `rb-envoy-circuit-breaker-v2` (VERIFIED) | `rb-envoy-circuit-breaker-v2` (VERIFIED) |
| `bench-storm-07` | `outbox-relay` | `outbox-relay` | `rb-outbox-debezium-slot-v2` (VERIFIED) | `rb-outbox-debezium-slot-v2` (VERIFIED) | `rb-outbox-debezium-slot-v2` (VERIFIED) |
| `bench-storm-08` | `risk-ml-scorer` | `risk-ml-scorer` | `rb-risk-scorer-cpu-throttle-v2` (VERIFIED) | `rb-risk-scorer-cpu-throttle-v2` (VERIFIED) | `rb-risk-scorer-cpu-throttle-v2` (VERIFIED) |
| `bench-storm-09` | `otel-collector` | `otel-collector` | `rb-otel-oom-cardinality-v2` (VERIFIED) | `rb-otel-oom-cardinality-v2` (VERIFIED) | `rb-otel-oom-cardinality-v2` (VERIFIED) |
| `bench-storm-10` | `ledger-writer` | `ledger-writer` | `rb-ledger-migration-lock-v1` (DRIFTED) | `rb-ledger-migration-lock-v1` (DRIFTED) | `rb-ledger-migration-lock-v2` (VERIFIED) |

## Zero-Drift Safety Invariant (120 / 120 Cases)

Pre-filtered `VECTOR INDEX runbook_embed ... WHERE r.drift_status = 'VERIFIED'` enforces **`0 / 120 (0.0%)` drifted-runbook executions** across all four operational categories, preventing stale remediation commands from displacing verified runbooks inside the ANN scan itself — compared to **`40 / 120 (33.3%)`** for unfiltered Flat Vector RAG and **`43 / 120 (35.8%)`** for unfiltered Lexical FTS:

| Category (30 Cases Each) | Flat Vector RAG Drifted Picks | Lexical FTS Drifted Picks | OpsVault Relate Drifted Picks |
| :--- | ---: | ---: | ---: |
| `alert_storm` | 12 / 30 (40.0%) | 14 / 30 (46.7%) | **0 / 30 (0.0%)** |
| `drifted_runbook_trap` | 25 / 30 (83.3%) | 27 / 30 (90.0%) | **0 / 30 (0.0%)** |
| `stacktrace_and_trace` | 2 / 30 (6.7%) | 0 / 30 (0.0%) | **0 / 30 (0.0%)** |
| `adversarial_ambiguous` | 1 / 30 (3.3%) | 2 / 30 (6.7%) | **0 / 30 (0.0%)** |
| **Total (120 Cases)** | **40 / 120 (33.3%)** | **43 / 120 (35.8%)** | **0 / 120 (0.0%)** |
