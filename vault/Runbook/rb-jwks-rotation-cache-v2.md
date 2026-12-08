---
type: Runbook
name: rb-jwks-rotation-cache-v2
title: JWKS Signing Key Rotation 401 Surge (OIDC Keyset v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/jwks-rotator]]'
REFERENCES_PATH:
- '[[CodePath/cp-src-auth-oidc_keyset_ring.go]]'
REFERENCES_VAR:
- '[[ConfigVar/AUTH_KEYSET_REFRESH_SEC]]'
---

# JWKS Signing Key Rotation 401 Surge (OIDC Keyset v2)

> **Service:** `jwks-rotator` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `jwks-rotator` or downstream callers: `jwt jwks 401 unauthorized token signature rotation oidc keyset`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `AUTH_KEYSET_REFRESH_SEC` binding and inspect `src/auth/oidc_keyset_ring.go` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/jwks-rotator -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/jwks-rotator --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=jwks-rotator
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/jwks-rotator
   kubectl -n prod rollout status deployment/jwks-rotator --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `AUTH_KEYSET_REFRESH_SEC` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service jwks-rotator` before closing the incident ticket.
