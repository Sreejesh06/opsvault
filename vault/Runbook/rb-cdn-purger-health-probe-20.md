---
type: Runbook
name: rb-cdn-purger-health-probe-20
title: 'Cdn Purger Readiness Probe & Heap Guard #20'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/cdn-purger]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-cdn_purger-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/CDN_PURGER_TIMEOUT_MS]]'
---

# Cdn Purger Readiness Probe & Heap Guard #20

> **Service:** `cdn-purger` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `cdn-purger` or downstream callers: `cdn-purger readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `CDN_PURGER_TIMEOUT_MS` binding and inspect `src/cdn_purger/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/cdn-purger -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/cdn-purger --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=cdn-purger
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/cdn-purger
   kubectl -n prod rollout status deployment/cdn-purger --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `CDN_PURGER_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service cdn-purger` before closing the incident ticket.
