---
type: Service
name: warehouse-sync
tier: commerce
owner: fulfillment
DEPENDS_ON:
- '[[Service/kafka-event-bus]]'
- '[[Service/outbox-relay]]'
---

# Service: `warehouse-sync`

Tier: `commerce` · Owner team: `fulfillment`.
