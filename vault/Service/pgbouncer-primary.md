---
type: Service
name: pgbouncer-primary
tier: data
owner: db-sre
DEPENDS_ON:
- '[[Service/orders-postgres]]'
---

# Service: `pgbouncer-primary`

Tier: `data` · Owner team: `db-sre`.
