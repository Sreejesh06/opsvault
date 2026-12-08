---
type: Runbook
name: rb-rate-limiter-burst-v2
title: API Rate Limiter Redis Lua Burst Rejections (v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/rate-limiter]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-edge-sliding_gcra.lua]]'
REFERENCES_VAR:
- '[[ConfigVar/EDGE_TOKEN_BUCKET_RATE]]'
---

# API Rate Limiter Redis Lua Burst Rejections (v2)

> **Service:** `rate-limiter` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `rate-limiter` or downstream callers: `rate limit 429 burst quota token bucket lua redis`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `EDGE_TOKEN_BUCKET_RATE` binding and inspect `src/edge/sliding_gcra.lua` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/rate-limiter -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/rate-limiter --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=rate-limiter
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/rate-limiter
   kubectl -n prod rollout status deployment/rate-limiter --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `EDGE_TOKEN_BUCKET_RATE` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service rate-limiter` before closing the incident ticket.
