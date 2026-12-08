---
type: Runbook
name: rb-postgres-wal-checkpoint-v2
title: PostgreSQL WAL Write Amplification & Fsync Stall (v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/orders-postgres]]'
REFERENCES_PATH:
- '[[CodePath/cp-infra-pg-patroni-cluster.yaml]]'
REFERENCES_VAR:
- '[[ConfigVar/POSTGRES_WAL_SEGMENT_SIZE_MB]]'
---

# PostgreSQL WAL Write Amplification & Fsync Stall (v2)

> **Service:** `orders-postgres` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `orders-postgres` or downstream callers: `postgres wal fsync checkpoint iops saturation slow disk write lock timeout`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `POSTGRES_WAL_SEGMENT_SIZE_MB` binding and inspect `infra/pg/patroni-cluster.yaml` at current `HEAD`:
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
2. **[CAUTIOUS_MUTATION]** Tune `POSTGRES_WAL_SEGMENT_SIZE_MB` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service orders-postgres` before closing the incident ticket.
