---
type: Service
name: payment-gateway
tier: payments
owner: payments
DEPENDS_ON:
- '[[Service/ledger-writer]]'
- '[[Service/pgbouncer-primary]]'
- '[[Service/outbox-relay]]'
- '[[Service/webhook-dispatcher]]'
---

# Service: `payment-gateway`

Tier: `payments` · Owner team: `payments`.
