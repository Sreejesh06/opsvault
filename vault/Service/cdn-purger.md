---
type: Service
name: cdn-purger
tier: edge
owner: platform-edge
DEPENDS_ON:
- '[[Service/catalog-service]]'
- '[[Service/kafka-event-bus]]'
---

# Service: `cdn-purger`

Tier: `edge` · Owner team: `platform-edge`.
