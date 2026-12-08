---
type: Service
name: web-storefront
tier: bff
owner: experience
DEPENDS_ON:
- '[[Service/graphql-federator]]'
- '[[Service/auth-token-signer]]'
- '[[Service/feature-flag-svc]]'
---

# Service: `web-storefront`

Tier: `bff` · Owner team: `experience`.
