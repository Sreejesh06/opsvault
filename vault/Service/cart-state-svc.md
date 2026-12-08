---
type: Service
name: cart-state-svc
tier: commerce
owner: checkout
DEPENDS_ON:
- '[[Service/session-redis]]'
- '[[Service/pricing-promotion-svc]]'
- '[[Service/catalog-service]]'
---

# Service: `cart-state-svc`

Tier: `commerce` · Owner team: `checkout`.
