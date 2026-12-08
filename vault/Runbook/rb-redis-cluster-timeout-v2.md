---
type: Runbook
name: rb-redis-cluster-timeout-v2
title: Redis Session Cache Eviction & Timeout (Valkey v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/session-redis]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-cache-valkey_glide.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/VALKEY_SOCKET_TIMEOUT_MS]]'
---

# Redis Session Cache Eviction & Timeout (Valkey v2)

> **Service:** `session-redis` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `session-redis` or downstream callers: `redis valkey eviction maxmemory timeout cache miss session lookup ttl`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `VALKEY_SOCKET_TIMEOUT_MS` binding and inspect `src/cache/valkey_glide.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/session-redis -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   redis-cli -h "$VALKEY_HOST" INFO memory | grep -E 'used_memory_rss|evicted_keys|maxmemory'
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=session-redis
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/session-redis
   kubectl -n prod rollout status deployment/session-redis --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `VALKEY_SOCKET_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service session-redis` before closing the incident ticket.
