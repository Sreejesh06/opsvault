---
type: Service
name: outbox-relay
tier: async
owner: data-infra
DEPENDS_ON:
- '[[Service/orders-postgres]]'
- '[[Service/kafka-event-bus]]'
---

# Service: `outbox-relay`

Tier: `async` · Owner team: `data-infra`.
