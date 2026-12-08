---
type: Runbook
name: rb-audit-trail-sink-health-probe-18
title: 'Audit Trail Sink Readiness Probe & Heap Guard #18'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/audit-trail-sink]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-audit_trail_sink-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/AUDIT_TRAIL_SINK_TIMEOUT_MS]]'
---

# Audit Trail Sink Readiness Probe & Heap Guard #18

> **Service:** `audit-trail-sink` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `audit-trail-sink` or downstream callers: `audit-trail-sink readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `AUDIT_TRAIL_SINK_TIMEOUT_MS` binding and inspect `src/audit_trail_sink/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/audit-trail-sink -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/audit-trail-sink --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=audit-trail-sink
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/audit-trail-sink
   kubectl -n prod rollout status deployment/audit-trail-sink --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `AUDIT_TRAIL_SINK_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service audit-trail-sink` before closing the incident ticket.
