---
type: Service
name: catalog-service
tier: commerce
owner: catalog
DEPENDS_ON:
- '[[Service/pgbouncer-primary]]'
- '[[Service/session-redis]]'
---

# Service: `catalog-service`

Tier: `commerce` · Owner team: `catalog`.
