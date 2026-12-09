# Reproducible Evaluation Evidence

Evaluated **120 held-out outage cases** (`30` alert storms, `30` drifted-runbook traps, `30` stacktrace/trace cases, `30` adversarial ambiguous cases) directly against `data/opsvault.rl` using `relate-db==1.6.0` with zero external API keys.

## Reproduce locally

```bash
.venv/bin/python scripts/benchmark.py
```

## Overall A/B Comparison (120 Cases)

| Strategy | Root-Cause Service Accuracy | Verified Runbook Precision@1 | Drifted Runbook Poison Rate | Median Latency | p95 Latency |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Flat Vector RAG (Unfiltered)** | 72.5% | 50.0% | 33.3% | 1.41 ms | 3.094 ms |
| **Lexical Full-Text (Unfiltered)** | 75.0% | 54.2% | 35.8% | 0.41 ms | 1.668 ms |
| **OpsVault (Relate 1.6 Hybrid + Graph)** | 95.0% | 93.3% | 0.0% | 1.36 ms | 8.172 ms |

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

## Observed Failure Modes & Engineering Boundaries

Across all 120 cases, OpsVault returned **8 imperfect match(es)** (all with `0.0%` drifted-runbook execution):

| Case | Kind | Expected | OpsVault Output | Why It Missed |
| :--- | :--- | :--- | :--- | :--- |
| `bench-trace-21` | `stacktrace_and_trace` | `web-storefront` / `rb-web-storefront-502-drain-v2` | `web-storefront` / `rb-web-storefront-health-probe-02` | Ambiguous symptom without service hint or deploy commit link |
| `bench-adv-21` | `adversarial_ambiguous` | `cdn-purger` / `rb-cdn-purger-health-probe-01` | `cdn-purger` / `rb-cdn-purger-health-probe-20` | Ambiguous symptom without service hint or deploy commit link |
| `bench-adv-25` | `adversarial_ambiguous` | `checkout-orchestrator` / `rb-checkout-threadpool-v2` | `edge-envoy` / `rb-envoy-circuit-breaker-v2` | Ambiguous symptom without service hint or deploy commit link |
| `bench-adv-26` | `adversarial_ambiguous` | `web-storefront` / `rb-web-storefront-502-drain-v2` | `edge-envoy` / `rb-envoy-circuit-breaker-v2` | Ambiguous symptom without service hint or deploy commit link |
| `bench-adv-27` | `adversarial_ambiguous` | `jwks-rotator` / `rb-jwks-rotation-cache-v2` | `mobile-bff` / `rb-mobile-bff-token-retry-v2` | Ambiguous symptom without service hint or deploy commit link |
| `bench-adv-28` | `adversarial_ambiguous` | `ledger-writer` / `rb-ledger-migration-lock-v2` | `inventory-allocator` / `rb-inventory-oversell-lock-v2` | Ambiguous symptom without service hint or deploy commit link |
| `bench-adv-29` | `adversarial_ambiguous` | `kafka-event-bus` / `rb-kafka-consumer-rebalance-v2` | `push-apns-worker` / `rb-push-apns-http2-v2` | Ambiguous symptom without service hint or deploy commit link |
| `bench-adv-30` | `adversarial_ambiguous` | `session-redis` / `rb-redis-cluster-timeout-v2` | `rate-limiter` / `rb-rate-limiter-burst-v2` | Ambiguous symptom without service hint or deploy commit link |
