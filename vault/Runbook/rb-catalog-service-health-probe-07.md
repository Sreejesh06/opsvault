---
type: Runbook
name: rb-catalog-service-health-probe-07
title: 'Catalog Service Readiness Probe & Heap Guard #7'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/catalog-service]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-catalog_service-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/CATALOG_SERVICE_TIMEOUT_MS]]'
---

# Catalog Service Readiness Probe & Heap Guard #7

> **Service:** `catalog-service` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `catalog-service` or downstream callers: `catalog-service readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `CATALOG_SERVICE_TIMEOUT_MS` binding and inspect `src/catalog_service/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/catalog-service -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/catalog-service --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=catalog-service
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/catalog-service
   kubectl -n prod rollout status deployment/catalog-service --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `CATALOG_SERVICE_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service catalog-service` before closing the incident ticket.
