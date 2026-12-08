---
type: Alert
name: alert-storm-03-rate-limiter
window_id: storm-03
fingerprint: 2ce8a136e23beaad
symptom: 'GCRA sliding window Lua script failing: OOM command not allowed'
severity: critical
source: pagerduty
occurrence_count: 240
epoch: 1796780000
FIRED_ON:
- '[[Service/rate-limiter]]'
---

Alert on `rate-limiter` (240 occurrences): GCRA sliding window Lua script failing: OOM command not allowed
