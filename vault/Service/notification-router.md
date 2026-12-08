---
type: Service
name: notification-router
tier: async
owner: comms
DEPENDS_ON:
- '[[Service/email-ses-worker]]'
- '[[Service/push-apns-worker]]'
- '[[Service/kafka-event-bus]]'
---

# Service: `notification-router`

Tier: `async` · Owner team: `comms`.
