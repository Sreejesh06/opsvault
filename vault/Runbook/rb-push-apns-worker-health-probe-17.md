---
type: Runbook
name: rb-push-apns-worker-health-probe-17
title: 'Push Apns Worker Readiness Probe & Heap Guard #17'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/push-apns-worker]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-push_apns_worker-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/PUSH_APNS_WORKER_TIMEOUT_MS]]'
---

# Push Apns Worker Readiness Probe & Heap Guard #17

> **Service:** `push-apns-worker` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `push-apns-worker` or downstream callers: `push-apns-worker readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `PUSH_APNS_WORKER_TIMEOUT_MS` binding and inspect `src/push_apns_worker/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/push-apns-worker -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/push-apns-worker --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=push-apns-worker
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/push-apns-worker
   kubectl -n prod rollout status deployment/push-apns-worker --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `PUSH_APNS_WORKER_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service push-apns-worker` before closing the incident ticket.
