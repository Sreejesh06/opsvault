---
type: Runbook
name: rb-webhook-hmac-retry-v2
title: Webhook Dispatcher Retry Storm & Queue Saturation (v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/webhook-dispatcher]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-webhooks-token_bucket_relay.py]]'
REFERENCES_VAR:
- '[[ConfigVar/DISPATCH_EXPONENTIAL_CAP_SEC]]'
---

# Webhook Dispatcher Retry Storm & Queue Saturation (v2)

> **Service:** `webhook-dispatcher` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `webhook-dispatcher` or downstream callers: `webhook retry storm 429 hmac callback backoff queue saturation`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `DISPATCH_EXPONENTIAL_CAP_SEC` binding and inspect `src/webhooks/token_bucket_relay.py` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/webhook-dispatcher -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/webhook-dispatcher --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=webhook-dispatcher
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/webhook-dispatcher
   kubectl -n prod rollout status deployment/webhook-dispatcher --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `DISPATCH_EXPONENTIAL_CAP_SEC` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service webhook-dispatcher` before closing the incident ticket.
