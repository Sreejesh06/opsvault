---
type: Runbook
name: rb-pricing-promotion-svc-health-probe-09
title: 'Pricing Promotion Svc Readiness Probe & Heap Guard #9'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/pricing-promotion-svc]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-pricing_promotion_svc-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/PRICING_PROMOTION_SVC_TIMEOUT_MS]]'
---

# Pricing Promotion Svc Readiness Probe & Heap Guard #9

> **Service:** `pricing-promotion-svc` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `pricing-promotion-svc` or downstream callers: `pricing-promotion-svc readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `PRICING_PROMOTION_SVC_TIMEOUT_MS` binding and inspect `src/pricing_promotion_svc/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/pricing-promotion-svc -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/pricing-promotion-svc --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=pricing-promotion-svc
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/pricing-promotion-svc
   kubectl -n prod rollout status deployment/pricing-promotion-svc --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `PRICING_PROMOTION_SVC_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service pricing-promotion-svc` before closing the incident ticket.
