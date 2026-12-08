---
type: Runbook
name: rb-ledger-migration-lock-v2
title: Ledger Writer DDL Migration AccessExclusiveLock Hang (Current v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/ledger-writer]]'
REFERENCES_PATH:
- '[[CodePath/cp-migrations-expand_contract_runner.py]]'
REFERENCES_VAR:
- '[[ConfigVar/SAFE_DDL_LOCK_TIMEOUT_MS]]'
---

# Ledger Writer DDL Migration AccessExclusiveLock Hang (Current v2)

> **Service:** `ledger-writer` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `ledger-writer` or downstream callers: `migration alter table lock deadlock exclusive schema ledger`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `SAFE_DDL_LOCK_TIMEOUT_MS` binding and inspect `migrations/expand_contract_runner.py` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/ledger-writer -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   psql "$DATABASE_URL" -c "SELECT state, wait_event_type, count(*) FROM pg_stat_activity GROUP BY 1,2 ORDER BY 3 DESC;"
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=ledger-writer
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/ledger-writer
   kubectl -n prod rollout status deployment/ledger-writer --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `SAFE_DDL_LOCK_TIMEOUT_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service ledger-writer` before closing the incident ticket.
