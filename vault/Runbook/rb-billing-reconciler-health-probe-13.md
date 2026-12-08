---
type: Runbook
name: rb-billing-reconciler-health-probe-13
title: 'Billing Reconciler Readiness Probe & Heap Guard #13'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/billing-reconciler]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-billing_reconciler-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/BILLING_RECONCILER_TIMEOUT_MS]]'
---

# Billing Reconciler Readiness Probe & Heap Guard #13

> **Service:** `billing-reconciler` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `billing-reconciler` or downstream callers: `billing-reconciler readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `BILLING_RECONCILER_TIMEOUT_MS` binding and inspect `src/billing_reconciler/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/billing-reconciler -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   psql "$DATABASE_URL" -c "SELECT state, wait_event_type, count(*) FROM pg_stat_activity GROUP BY 1,2 ORDER BY 3 DESC;"
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=billing-reconciler
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/billing-reconciler
   kubectl -n prod rollout status deployment/billing-reconciler --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `BILLING_RECONCILER_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service billing-reconciler` before closing the incident ticket.
