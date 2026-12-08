---
name: opsvault
description: Query OpsVault's embedded Relate Markdown Vault and .rl incident causal graph to triage cascading alert storms, audit drifted runbooks, and rehearse remediations safely.
---

# OpsVault Agent Skill

Use `opsvault` (or `relate --json`) when investigating microservice outages, verifying whether a Markdown runbook is still valid at `HEAD`, or scanning a repository into an embedded Relate graph.

## Fast Commands

1. **Collapse an alert storm to its upstream root commit & safe runbook:**
   ```bash
   opsvault triage --storm storm-01 --json
   ```
2. **Audit direct and transitive runbook drift (CI gate):**
   ```bash
   opsvault audit-drift --json
   opsvault audit-drift --ci
   ```
3. **Query the graph safely (planner-enforced read-only via `conn.classify()`):**
   ```bash
   opsvault query "MATCH (r:Runbook {drift_status: 'DRIFTED'})-[:GUARDS]->(s:Service) RETURN r.name, s.name" --json
   ```
4. **Query the raw Markdown Vault directly without sidecars:**
   ```bash
   relate -d ./vault --read-only --json "MATCH (s:Service)-[:DEPENDS_ON]->+(up:Service) WHERE s.name = 'web-storefront' RETURN DISTINCT up.name"
   ```
5. **Rehearse a patch transactionally (rolls back cleanly):**
   ```bash
   opsvault rehearse --runbook rb-pgbouncer-pool-saturation-legacy --fix-var DB_POOL_MAX=PG_MAX_POOL_SIZE --json
   ```
6. **Simulate a proposed deploy's blast radius & Historical Outage Deja-Vu (uncommitted transaction + rollback):**
   ```bash
   opsvault preflight --service jwks-rotator --rename-var AUTH_KEYSET_REFRESH_SEC=OIDC_RING_TTL_MS --json
   ```
