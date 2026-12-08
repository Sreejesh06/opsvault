---
type: Runbook
name: rb-metrics-aggregator-health-probe-19
title: 'Metrics Aggregator Readiness Probe & Heap Guard #19'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/metrics-aggregator]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-metrics_aggregator-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/METRICS_AGGREGATOR_TIMEOUT_MS]]'
---

# Metrics Aggregator Readiness Probe & Heap Guard #19

> **Service:** `metrics-aggregator` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `metrics-aggregator` or downstream callers: `metrics-aggregator readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `METRICS_AGGREGATOR_TIMEOUT_MS` binding and inspect `src/metrics_aggregator/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/metrics-aggregator -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/metrics-aggregator --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=metrics-aggregator
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/metrics-aggregator
   kubectl -n prod rollout status deployment/metrics-aggregator --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `METRICS_AGGREGATOR_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service metrics-aggregator` before closing the incident ticket.
