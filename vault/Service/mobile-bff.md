---
type: Service
name: mobile-bff
tier: bff
owner: experience
DEPENDS_ON:
- '[[Service/graphql-federator]]'
- '[[Service/auth-token-signer]]'
- '[[Service/push-apns-worker]]'
---

# Service: `mobile-bff`

Tier: `bff` · Owner team: `experience`.
