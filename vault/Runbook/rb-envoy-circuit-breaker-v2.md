---
type: Runbook
name: rb-envoy-circuit-breaker-v2
title: Edge Envoy 503 Upstream Circuit Breaker Trip (xDS Control Plane v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/edge-envoy]]'
REFERENCES_PATH:
- '[[CodePath/cp-deploy-envoy-xds-control-plane.yaml]]'
REFERENCES_VAR:
- '[[ConfigVar/EDGE_OUTLIER_MAX_EJECTION_PCT]]'
---

# Edge Envoy 503 Upstream Circuit Breaker Trip (xDS Control Plane v2)

> **Service:** `edge-envoy` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `edge-envoy` or downstream callers: `envoy 502 503 504 upstream circuit breaker ingress gateway timeout`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `EDGE_OUTLIER_MAX_EJECTION_PCT` binding and inspect `deploy/envoy/xds-control-plane.yaml` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/edge-envoy -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/edge-envoy --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=edge-envoy
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/edge-envoy
   kubectl -n prod rollout status deployment/edge-envoy --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `EDGE_OUTLIER_MAX_EJECTION_PCT` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service edge-envoy` before closing the incident ticket.
