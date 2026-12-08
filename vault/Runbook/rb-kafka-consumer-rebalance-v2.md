---
type: Runbook
name: rb-kafka-consumer-rebalance-v2
title: Kafka Consumer Group Rebalance Storm (Sarama v1) (Current v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/kafka-event-bus]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-stream-franz_consumer.go]]'
REFERENCES_VAR:
- '[[ConfigVar/CONSUMER_HEARTBEAT_DEADLINE_MS]]'
---

# Kafka Consumer Group Rebalance Storm (Sarama v1) (Current v2)

> **Service:** `kafka-event-bus` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `kafka-event-bus` or downstream callers: `kafka consumer lag partition rebalance offset dlq broker timeout`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `CONSUMER_HEARTBEAT_DEADLINE_MS` binding and inspect `src/stream/franz_consumer.go` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/kafka-event-bus -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kafka-consumer-groups.sh --bootstrap-server "$KAFKA_BROKERS" --describe --all-groups | head -n 30
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=kafka-event-bus
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/kafka-event-bus
   kubectl -n prod rollout status deployment/kafka-event-bus --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `CONSUMER_HEARTBEAT_DEADLINE_MS` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service kafka-event-bus` before closing the incident ticket.
