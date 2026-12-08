---
type: Service
name: ledger-writer
tier: payments
owner: fin-core
DEPENDS_ON:
- '[[Service/pgbouncer-primary]]'
- '[[Service/kafka-event-bus]]'
- '[[Service/audit-trail-sink]]'
---

# Service: `ledger-writer`

Tier: `payments` · Owner team: `fin-core`.
