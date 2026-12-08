---
type: Runbook
name: rb-checkout-threadpool-v2
title: Checkout Orchestrator Event-Loop / Threadpool Starvation (v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/checkout-orchestrator]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-checkout-dag_orchestrator.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/CHECKOUT_WORKER_CONCURRENCY]]'
---

# Checkout Orchestrator Event-Loop / Threadpool Starvation (v2)

> **Service:** `checkout-orchestrator` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `checkout-orchestrator` or downstream callers: `checkout cpu threadpool eventloop starvation latency spike timeout`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `CHECKOUT_WORKER_CONCURRENCY` binding and inspect `src/checkout/dag_orchestrator.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/checkout-orchestrator -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/checkout-orchestrator --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=checkout-orchestrator
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/checkout-orchestrator
   kubectl -n prod rollout status deployment/checkout-orchestrator --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `CHECKOUT_WORKER_CONCURRENCY` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service checkout-orchestrator` before closing the incident ticket.
