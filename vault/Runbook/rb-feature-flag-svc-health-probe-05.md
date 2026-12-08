---
type: Runbook
name: rb-feature-flag-svc-health-probe-05
title: 'Feature Flag Svc Readiness Probe & Heap Guard #5'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/feature-flag-svc]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-feature_flag_svc-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/FEATURE_FLAG_SVC_TIMEOUT_MS]]'
---

# Feature Flag Svc Readiness Probe & Heap Guard #5

> **Service:** `feature-flag-svc` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `feature-flag-svc` or downstream callers: `feature-flag-svc readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `FEATURE_FLAG_SVC_TIMEOUT_MS` binding and inspect `src/feature_flag_svc/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/feature-flag-svc -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/feature-flag-svc --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=feature-flag-svc
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/feature-flag-svc
   kubectl -n prod rollout status deployment/feature-flag-svc --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `FEATURE_FLAG_SVC_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service feature-flag-svc` before closing the incident ticket.
