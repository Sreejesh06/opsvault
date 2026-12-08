---
type: Runbook
name: rb-payment-idempotency-lock-v2
title: Payment Gateway Double-Charge & Idempotency Lock Stall (Fencing Lock v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/payment-gateway]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-payments-outbox_fencing_lock.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/PAYMENT_LEDGER_LOCK_SEC]]'
---

# Payment Gateway Double-Charge & Idempotency Lock Stall (Fencing Lock v2)

> **Service:** `payment-gateway` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `payment-gateway` or downstream callers: `payment psp idempotency duplicate charge settlement timeout lock`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `PAYMENT_LEDGER_LOCK_SEC` binding and inspect `src/payments/outbox_fencing_lock.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/payment-gateway -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/payment-gateway --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=payment-gateway
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/payment-gateway
   kubectl -n prod rollout status deployment/payment-gateway --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `PAYMENT_LEDGER_LOCK_SEC` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service payment-gateway` before closing the incident ticket.
