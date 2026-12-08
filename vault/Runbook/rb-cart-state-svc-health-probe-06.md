---
type: Runbook
name: rb-cart-state-svc-health-probe-06
title: 'Cart State Svc Readiness Probe & Heap Guard #6'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/cart-state-svc]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-cart_state_svc-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/CART_STATE_SVC_TIMEOUT_MS]]'
---

# Cart State Svc Readiness Probe & Heap Guard #6

> **Service:** `cart-state-svc` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `cart-state-svc` or downstream callers: `cart-state-svc readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `CART_STATE_SVC_TIMEOUT_MS` binding and inspect `src/cart_state_svc/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/cart-state-svc -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/cart-state-svc --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=cart-state-svc
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/cart-state-svc
   kubectl -n prod rollout status deployment/cart-state-svc --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `CART_STATE_SVC_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service cart-state-svc` before closing the incident ticket.
