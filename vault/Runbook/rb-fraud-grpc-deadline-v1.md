---
type: Runbook
name: rb-fraud-grpc-deadline-v1
title: Fraud Feature Service gRPC Deadline Exceeded (v1)
drift_status: DRIFTED
severity: critical
last_verified_epoch: 1796727400
GUARDS:
- '[[Service/fraud-feature-svc]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-risk-grpc_pool_v1.py]]'
REFERENCES_VAR:
- '[[ConfigVar/GRPC_MAX_RECV_MB]]'
---

# Fraud Feature Service gRPC Deadline Exceeded (v1)

> **Service:** `fraud-feature-svc` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** WARNING: Legacy pre-refactor procedure retained for lineage audit.

## Trigger Symptoms
- Alerts firing on `fraud-feature-svc` or downstream callers: `fraud scoring grpc deadline unavailable rst_stream latency`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `GRPC_MAX_RECV_MB` binding and inspect `src/risk/grpc_pool_v1.py` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/fraud-feature-svc -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/fraud-feature-svc --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=fraud-feature-svc
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/fraud-feature-svc
   kubectl -n prod rollout status deployment/fraud-feature-svc --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `GRPC_MAX_RECV_MB` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service fraud-feature-svc` before closing the incident ticket.
