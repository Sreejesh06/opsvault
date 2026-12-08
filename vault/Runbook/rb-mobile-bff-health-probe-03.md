---
type: Runbook
name: rb-mobile-bff-health-probe-03
title: 'Mobile Bff Readiness Probe & Heap Guard #3'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/mobile-bff]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-mobile_bff-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/MOBILE_BFF_TIMEOUT_MS]]'
---

# Mobile Bff Readiness Probe & Heap Guard #3

> **Service:** `mobile-bff` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `mobile-bff` or downstream callers: `mobile-bff readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `MOBILE_BFF_TIMEOUT_MS` binding and inspect `src/mobile_bff/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/mobile-bff -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/mobile-bff --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=mobile-bff
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/mobile-bff
   kubectl -n prod rollout status deployment/mobile-bff --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `MOBILE_BFF_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service mobile-bff` before closing the incident ticket.
