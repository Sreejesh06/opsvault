---
type: Runbook
name: rb-risk-scorer-cpu-throttle-v2
title: Risk ML Scorer CPU CFS Throttling & FP32 Fallback
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/risk-ml-scorer]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-risk_ml_scorer-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/RISK_ML_SCORER_TIMEOUT_MS]]'
---

# Risk ML Scorer CPU CFS Throttling & FP32 Fallback

> **Service:** `risk-ml-scorer` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `risk-ml-scorer` or downstream callers: `cpu cgroup throttle inference latency grpc timeout risk ml scorer onnx`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `RISK_ML_SCORER_TIMEOUT_MS` binding and inspect `src/risk_ml_scorer/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/risk-ml-scorer -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/risk-ml-scorer --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=risk-ml-scorer
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/risk-ml-scorer
   kubectl -n prod rollout status deployment/risk-ml-scorer --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `RISK_ML_SCORER_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service risk-ml-scorer` before closing the incident ticket.
