---
type: Runbook
name: rb-otel-oom-cardinality-v2
title: OTel Collector OOMKilled (High-Cardinality Tag Explosion v1) (Current v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/otel-collector]]'
REFERENCES_PATH:
- '[[CodePath/cp-deploy-otel-tail-sampling-pipeline.yaml]]'
REFERENCES_VAR:
- '[[ConfigVar/COLLECTOR_BALLAST_MIB]]'
---

# OTel Collector OOMKilled (High-Cardinality Tag Explosion v1) (Current v2)

> **Service:** `otel-collector` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `otel-collector` or downstream callers: `otel collector oomkilled memory 137 cardinality metrics span`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `COLLECTOR_BALLAST_MIB` binding and inspect `deploy/otel/tail-sampling-pipeline.yaml` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/otel-collector -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/otel-collector --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=otel-collector
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/otel-collector
   kubectl -n prod rollout status deployment/otel-collector --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `COLLECTOR_BALLAST_MIB` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service otel-collector` before closing the incident ticket.
