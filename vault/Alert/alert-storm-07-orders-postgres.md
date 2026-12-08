---
type: Alert
name: alert-storm-07-orders-postgres
window_id: storm-07
fingerprint: 67481450f5a8ffd4
symptom: pg_wal disk utilization 91% approaching ENOSPC threshold
severity: critical
source: pagerduty
occurrence_count: 24
epoch: 1796860000
FIRED_ON:
- '[[Service/orders-postgres]]'
---

Alert on `orders-postgres` (24 occurrences): pg_wal disk utilization 91% approaching ENOSPC threshold
