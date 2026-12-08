---
type: Runbook
name: rb-email-ses-worker-health-probe-16
title: 'Email Ses Worker Readiness Probe & Heap Guard #16'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/email-ses-worker]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-email_ses_worker-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/EMAIL_SES_WORKER_TIMEOUT_MS]]'
---

# Email Ses Worker Readiness Probe & Heap Guard #16

> **Service:** `email-ses-worker` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `email-ses-worker` or downstream callers: `email-ses-worker readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `EMAIL_SES_WORKER_TIMEOUT_MS` binding and inspect `src/email_ses_worker/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/email-ses-worker -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/email-ses-worker --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=email-ses-worker
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/email-ses-worker
   kubectl -n prod rollout status deployment/email-ses-worker --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `EMAIL_SES_WORKER_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service email-ses-worker` before closing the incident ticket.
