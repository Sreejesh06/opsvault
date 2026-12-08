---
type: Runbook
name: rb-auth-mtls-cert-v2
title: Internal mTLS Handshake & Expired Sidecar Cert (SPIFFE SVID v2)
drift_status: VERIFIED
severity: critical
last_verified_epoch: 1796739900
GUARDS:
- '[[Service/auth-token-signer]]'
REFERENCES_PATH:
- '[[CodePath/cp-deploy-spiffe-spire-agent.conf]]'
REFERENCES_VAR:
- '[[ConfigVar/SPIFFE_WORKLOAD_SOCKET]]'
---

# Internal mTLS Handshake & Expired Sidecar Cert (SPIFFE SVID v2)

> **Service:** `auth-token-signer` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** Verified against current HEAD deployment manifests and active config schema.

## Trigger Symptoms
- Alerts firing on `auth-token-signer` or downstream callers: `tls mtls certificate x509 handshake expired ssl ca failure`.
- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.

## Diagnostic Verification
1. **[READ_ONLY]** Verify active `SPIFFE_WORKLOAD_SOCKET` binding and inspect `deploy/spiffe/spire-agent.conf` at current `HEAD`:
   ```bash
   kubectl -n prod get deploy/auth-token-signer -o jsonpath='{.spec.template.spec.containers[0].env}'
   ```
2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:
   ```bash
   kubectl -n prod logs deploy/auth-token-signer --since=15m | tail -n 80
   ```
3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:
   ```bash
   kubectl -n prod top pods -l app=auth-token-signer
   ```

## Mitigation & Rollback
1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:
   ```bash
   kubectl -n prod rollout undo deployment/auth-token-signer
   kubectl -n prod rollout status deployment/auth-token-signer --timeout=90s
   ```
2. **[CAUTIOUS_MUTATION]** Tune `SPIFFE_WORKLOAD_SOCKET` safely within downstream capacity ceilings and drain unhealthy pods.

## Post-Incident Verification
- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.
- Run `opsvault audit-drift --service auth-token-signer` before closing the incident ticket.
