---
type: Runbook
name: rb-invoice-renderer-health-probe-14
title: 'Invoice Renderer Readiness Probe & Heap Guard #14'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/invoice-renderer]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-invoice_renderer-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/INVOICE_RENDERER_TIMEOUT_MS]]'
---

# Invoice Renderer Readiness Probe & Heap Guard #14

> **Service:** `invoice-renderer` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `invoice-renderer` or downstream callers: `invoice-renderer readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `INVOICE_RENDERER_TIMEOUT_MS` binding and inspect `src/invoice_renderer/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/invoice-renderer -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/invoice-renderer --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=invoice-renderer
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/invoice-renderer
   kubectl -n prod rollout status deployment/invoice-renderer --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `INVOICE_RENDERER_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service invoice-renderer` before closing the incident ticket.
