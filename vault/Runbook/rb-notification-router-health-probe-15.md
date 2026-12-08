---
type: Runbook
name: rb-notification-router-health-probe-15
title: 'Notification Router Readiness Probe & Heap Guard #15'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/notification-router]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-notification_router-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/NOTIFICATION_ROUTER_TIMEOUT_MS]]'
---

# Notification Router Readiness Probe & Heap Guard #15

> **Service:** `notification-router` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `notification-router` or downstream callers: `notification-router readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `NOTIFICATION_ROUTER_TIMEOUT_MS` binding and inspect `src/notification_router/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/notification-router -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/notification-router --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=notification-router
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/notification-router
   kubectl -n prod rollout status deployment/notification-router --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `NOTIFICATION_ROUTER_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service notification-router` before closing the incident ticket.
