---
type: Service
name: inventory-allocator
tier: commerce
owner: fulfillment
DEPENDS_ON:
- '[[Service/pgbouncer-primary]]'
- '[[Service/warehouse-sync]]'
- '[[Service/kafka-event-bus]]'
---

# Service: `inventory-allocator`

Tier: `commerce` · Owner team: `fulfillment`.
