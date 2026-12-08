---
type: Service
name: edge-envoy
tier: edge
owner: platform-edge
DEPENDS_ON:
- '[[Service/web-storefront]]'
- '[[Service/mobile-bff]]'
- '[[Service/rate-limiter]]'
- '[[Service/auth-token-signer]]'
---

# Service: `edge-envoy`

Tier: `edge` · Owner team: `platform-edge`.
