---
type: Service
name: graphql-federator
tier: bff
owner: api-platform
DEPENDS_ON:
- '[[Service/checkout-orchestrator]]'
- '[[Service/catalog-service]]'
- '[[Service/cart-state-svc]]'
- '[[Service/search-indexer]]'
---

# Service: `graphql-federator`

Tier: `bff` · Owner team: `api-platform`.
