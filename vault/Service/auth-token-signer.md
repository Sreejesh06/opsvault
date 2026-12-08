---
type: Service
name: auth-token-signer
tier: security
owner: identity
DEPENDS_ON:
- '[[Service/jwks-rotator]]'
- '[[Service/session-redis]]'
- '[[Service/orders-postgres]]'
---

# Service: `auth-token-signer`

Tier: `security` · Owner team: `identity`.
