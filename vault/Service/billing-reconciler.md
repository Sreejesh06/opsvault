---
type: Service
name: billing-reconciler
tier: payments
owner: fin-core
DEPENDS_ON:
- '[[Service/orders-postgres]]'
- '[[Service/invoice-renderer]]'
---

# Service: `billing-reconciler`

Tier: `payments` · Owner team: `fin-core`.
