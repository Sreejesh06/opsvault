---
type: Runbook
name: rb-search-indexer-health-probe-08
title: 'Search Indexer Readiness Probe & Heap Guard #8'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/search-indexer]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-search_indexer-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/SEARCH_INDEXER_TIMEOUT_MS]]'
---

# Search Indexer Readiness Probe & Heap Guard #8

> **Service:** `search-indexer` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `search-indexer` or downstream callers: `search-indexer readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `SEARCH_INDEXER_TIMEOUT_MS` binding and inspect `src/search_indexer/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/search-indexer -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/search-indexer --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=search-indexer
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/search-indexer
   kubectl -n prod rollout status deployment/search-indexer --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `SEARCH_INDEXER_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service search-indexer` before closing the incident ticket.
