---
type: Runbook
name: rb-graphql-federator-health-probe-04
title: 'Graphql Federator Readiness Probe & Heap Guard #4'
drift_status: VERIFIED
severity: high
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/graphql-federator]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-graphql_federator-service.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/GRAPHQL_FEDERATOR_TIMEOUT_MS]]'
---

# Graphql Federator Readiness Probe & Heap Guard #4

> **Service:** `graphql-federator` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `graphql-federator` or downstream callers: `graphql-federator readiness probe liveness http 503 thread saturation memory`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `GRAPHQL_FEDERATOR_TIMEOUT_MS` binding and inspect `src/graphql_federator/service.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/graphql-federator -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/graphql-federator --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=graphql-federator
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/graphql-federator
   kubectl -n prod rollout status deployment/graphql-federator --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `GRAPHQL_FEDERATOR_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service graphql-federator` before closing the incident ticket.
