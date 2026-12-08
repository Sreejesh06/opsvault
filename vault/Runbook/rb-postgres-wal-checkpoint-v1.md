---
type: Runbook
name: rb-postgres-wal-checkpoint-v1
title: PostgreSQL WAL Write Amplification & Fsync Stall (v1)
drift_status: DRIFTED
severity: critical
last_verified_epoch: 1796723400
GUARDS:
- '[[Service/orders-postgres]]'
REFERENCES_PATH:
- '[[CodePath/cp-infra-pg-postgresql.legacy.conf]]'
REFERENCES_VAR:
- '[[ConfigVar/PG_WAL_BUFFERS_MB]]'
---

# PostgreSQL WAL Write Amplification & Fsync Stall (v1)

> **Service:** `orders-postgres` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** WARNING: Legacy pre-refactor procedure retained for lineage audit.

## Trigger Symptoms
- Alerts firing on `orders-postgres` or downstream callers: `postgres wal fsync checkpoint iops saturation slow disk write lock timeout`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `PG_WAL_BUFFERS_MB` binding and inspect `infra/pg/postgresql.legacy.conf` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/orders-postgres -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   psql "$DATABASE_URL" -c "SELECT state, wait_event_type, count(*) FROM pg_stat_activity GROUP BY 1,2 ORDER BY 3 DESC;"
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=orders-postgres
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/orders-postgres
   kubectl -n prod rollout status deployment/orders-postgres --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `PG_WAL_BUFFERS_MB` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service orders-postgres` before closing the incident ticket.
