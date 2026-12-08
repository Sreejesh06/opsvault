---
type: Runbook
name: rb-merchant-settlement-health-probe-12
title: 'Merchant Settlement Readiness Probe & Heap Guard #12'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/merchant-settlement]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-merchant_settlement-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/MERCHANT_SETTLEMENT_TIMEOUT_MS]]'
---

# Merchant Settlement Readiness Probe & Heap Guard #12

> **Service:** `merchant-settlement` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `merchant-settlement` or downstream callers: `merchant-settlement readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `MERCHANT_SETTLEMENT_TIMEOUT_MS` binding and inspect `src/merchant_settlement/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/merchant-settlement -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/merchant-settlement --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=merchant-settlement
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/merchant-settlement
   kubectl -n prod rollout status deployment/merchant-settlement --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `MERCHANT_SETTLEMENT_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service merchant-settlement` before closing the incident ticket.
