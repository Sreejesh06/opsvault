---
type: Service
name: merchant-settlement
tier: payments
owner: fin-core
DEPENDS_ON:
- '[[Service/ledger-writer]]'
- '[[Service/pgbouncer-primary]]'
- '[[Service/billing-reconciler]]'
---

# Service: `merchant-settlement`

Tier: `payments` · Owner team: `fin-core`.
