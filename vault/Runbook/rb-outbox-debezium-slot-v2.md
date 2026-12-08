---
type: Runbook
name: rb-outbox-debezium-slot-v2
title: Outbox Relay CDC Replication Slot Bloat (v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/outbox-relay]]'
REFERENCES_PATH:
- '[[CodePath/cp-config-cdc-connector.toml]]'
REFERENCES_VAR:
- '[[ConfigVar/CDC_WAL_RETENTION_BYTES]]'
---

# Outbox Relay CDC Replication Slot Bloat (v2)

> **Service:** `outbox-relay` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `outbox-relay` or downstream callers: `outbox cdc debezium replication slot wal disk bloat relay lag`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `CDC_WAL_RETENTION_BYTES` binding and inspect `config/cdc-connector.toml` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/outbox-relay -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kafka-consumer-groups.sh --bootstrap-server "$KAFKA_BROKERS" --describe --all-groups | head -n 30
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=outbox-relay
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/outbox-relay
   kubectl -n prod rollout status deployment/outbox-relay --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `CDC_WAL_RETENTION_BYTES` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service outbox-relay` before closing the incident ticket.
