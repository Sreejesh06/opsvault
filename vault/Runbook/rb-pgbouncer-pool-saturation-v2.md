---
type: Runbook
name: rb-pgbouncer-pool-saturation-v2
title: PgBouncer Pool Exhaustion (Patroni / PgBouncer v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/pgbouncer-primary]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-db-pg_pool.ts]]'
REFERENCES_VAR:
- '[[ConfigVar/PG_MAX_POOL_SIZE]]'
---

# PgBouncer Pool Exhaustion (Patroni / PgBouncer v2)

> **Service:** `pgbouncer-primary` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `pgbouncer-primary` or downstream callers: `pgbouncer connection pool timeout remaining connection slots reserved max_connections pg_stat_activity`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `PG_MAX_POOL_SIZE` binding and inspect `src/db/pg_pool.ts` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/pgbouncer-primary -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   psql "$DATABASE_URL" -c "SELECT state, wait_event_type, count(*) FROM pg_stat_activity GROUP BY 1,2 ORDER BY 3 DESC;"
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=pgbouncer-primary
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/pgbouncer-primary
   kubectl -n prod rollout status deployment/pgbouncer-primary --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `PG_MAX_POOL_SIZE` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service pgbouncer-primary` before closing the incident ticket.
