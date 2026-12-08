---
type: Runbook
name: rb-warehouse-sync-health-probe-11
title: 'Warehouse Sync Readiness Probe & Heap Guard #11'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/warehouse-sync]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-warehouse_sync-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/WAREHOUSE_SYNC_TIMEOUT_MS]]'
---

# Warehouse Sync Readiness Probe & Heap Guard #11

> **Service:** `warehouse-sync` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `warehouse-sync` or downstream callers: `warehouse-sync readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `WAREHOUSE_SYNC_TIMEOUT_MS` binding and inspect `src/warehouse_sync/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/warehouse-sync -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kafka-consumer-groups.sh --bootstrap-server "$KAFKA_BROKERS" --describe --all-groups | head -n 30
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=warehouse-sync
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/warehouse-sync
   kubectl -n prod rollout status deployment/warehouse-sync --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `WAREHOUSE_SYNC_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service warehouse-sync` before closing the incident ticket.
