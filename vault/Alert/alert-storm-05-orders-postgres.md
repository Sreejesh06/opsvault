---
type: Alert
name: alert-storm-05-orders-postgres
window_id: storm-05
fingerprint: ae08f3a41a6a7742
symptom: Forced checkpoints every 18s; NVMe await > 140ms
severity: critical
source: pagerduty
occurrence_count: 26
epoch: 1796820000
FIRED_ON:
- '[[Service/orders-postgres]]'
---

Alert on `orders-postgres` (26 occurrences): Forced checkpoints every 18s; NVMe await > 140ms
