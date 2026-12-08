---
type: Service
name: fraud-feature-svc
tier: risk
owner: trust-safety
DEPENDS_ON:
- '[[Service/risk-ml-scorer]]'
- '[[Service/session-redis]]'
---

# Service: `fraud-feature-svc`

Tier: `risk` · Owner team: `trust-safety`.
