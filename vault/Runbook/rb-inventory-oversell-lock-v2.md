---
type: Runbook
name: rb-inventory-oversell-lock-v2
title: Inventory Allocator Row-Lock Contention & Oversell Guard (v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/inventory-allocator]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-inventory-skip_locked_lease.sql]]'
REFERENCES_VAR:
- '[[ConfigVar/RESERVATION_LEASE_TTL_MS]]'
---

# Inventory Allocator Row-Lock Contention & Oversell Guard (v2)

> **Service:** `inventory-allocator` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `inventory-allocator` or downstream callers: `inventory reservation deadlock lock contention oversell warehouse`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `RESERVATION_LEASE_TTL_MS` binding and inspect `src/inventory/skip_locked_lease.sql` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/inventory-allocator -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/inventory-allocator --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=inventory-allocator
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/inventory-allocator
   kubectl -n prod rollout status deployment/inventory-allocator --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `RESERVATION_LEASE_TTL_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service inventory-allocator` before closing the incident ticket.
