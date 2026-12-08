---
type: Service
name: webhook-dispatcher
tier: async
owner: integrations
DEPENDS_ON:
- '[[Service/kafka-event-bus]]'
- '[[Service/session-redis]]'
---

# Service: `webhook-dispatcher`

Tier: `async` · Owner team: `integrations`.
