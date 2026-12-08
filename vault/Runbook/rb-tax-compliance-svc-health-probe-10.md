---
type: Runbook
name: rb-tax-compliance-svc-health-probe-10
title: 'Tax Compliance Svc Readiness Probe & Heap Guard #10'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/tax-compliance-svc]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-tax_compliance_svc-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/TAX_COMPLIANCE_SVC_TIMEOUT_MS]]'
---

# Tax Compliance Svc Readiness Probe & Heap Guard #10

> **Service:** `tax-compliance-svc` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `tax-compliance-svc` or downstream callers: `tax-compliance-svc readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `TAX_COMPLIANCE_SVC_TIMEOUT_MS` binding and inspect `src/tax_compliance_svc/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/tax-compliance-svc -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/tax-compliance-svc --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=tax-compliance-svc
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/tax-compliance-svc
   kubectl -n prod rollout status deployment/tax-compliance-svc --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `TAX_COMPLIANCE_SVC_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service tax-compliance-svc` before closing the incident ticket.
