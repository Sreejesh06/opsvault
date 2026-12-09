---
name: opsvault
description: Query OpsVault's embedded Relate Markdown Vault and .rl incident causal graph to triage cascading alert storms, audit drifted runbooks, run preflight deploy checks, and rehearse remediations safely.
version: 1.0.0
---

# OpsVault Agent Skill

Use `opsvault`, `opsvault-mcp`, or `relate --read-only --json` when investigating microservice outages, verifying whether Markdown runbooks match `HEAD`, simulating deploy blast radius, or scanning a repository into an embedded Relate graph.

## Agent Rules (Always Follow)

1. Verify environment availability first (`opsvault --help`, and `relate --version` when running raw vault queries).
2. Inspect `vault/ontology.yaml` or run `CALL db.ontology.get()` / `CALL db.schema.nodeTypeProperties()` before writing custom Cypher queries.
3. Always use `$parameters` instead of string interpolation in Cypher, and bound exploratory queries with `LIMIT`.
4. Prefer read-only access when auditing (`opsvault query`, `opsvault triage`, `opsvault audit-drift`, or `relate -d ./vault --read-only --json`). Never `rm` files directly inside `vault/` and never leave `.relate*` lock or sidecar files in `vault/`.
5. Preview state changes before committing (`opsvault preflight`, `opsvault rehearse`, or `opsvault heal` without `--apply`).

## Selection Guidance

| Task | Preferred Interface | Notes |
| :--- | :--- | :--- |
| Interactive agent tool calls | `opsvault-mcp` (9 MCP tools) | Structured JSON responses over stdio |
| Shell / CI automation | `opsvault ... --json` (10 subcommands) | Exits non-zero on `--ci` drift/BLOCK or blocked writes |
| Native Relate command extension | `relate run opsvault -d ./data/opsvault.rl` | Stdlib MCP `2025-06-18` client (`triage`, `audit`, `stats`) |
| Raw Markdown Vault inspection | `relate -d ./vault --read-only --json` | Queries `vault/` directly with zero sidecar locks |
| One-process Bolt + HTTP + MCP | `opsvault serve` | Wraps `relate serve` over `data/opsvault.rl` |

## All 10 CLI Commands (`opsvault`)

1. **`stats` — Inspect graph inventory and Relate indexes:**
   ```bash
   opsvault stats --json
   ```
2. **`triage` — Collapse an alert storm to its upstream root commit and verified runbook:**
   ```bash
   opsvault triage --storm storm-01 --json
   ```
3. **`audit-drift` — Detect direct and transitive multi-hop runbook drift (supports CI gate):**
   ```bash
   opsvault audit-drift --json
   opsvault audit-drift --service pgbouncer-primary --json
   opsvault audit-drift --ci
   ```
4. **`preflight` — Simulate a proposed deploy, variable rename, or unified git diff inside an uncommitted transaction:**
   ```bash
   opsvault preflight --service jwks-rotator --rename-var AUTH_KEYSET_REFRESH_SEC=OIDC_RING_TTL_MS --json
   opsvault preflight --patch examples/patches/pr_1842_jwks_rename.patch
   opsvault preflight --patch examples/patches/pr_1849_valkey_delete.patch --ci
   opsvault preflight --git-diff HEAD --json
   ```
5. **`ingest` — Scrub secrets and ingest Sentry, Alertmanager, PagerDuty v2, or OTLP payloads:**
   ```bash
   opsvault -d /tmp/opsvault-copy.rl ingest examples/payloads/sentry_pg_pool_exception.json --json
   ```
6. **`heal` — Preview or apply runbook edge rewiring and unified Markdown diffs:**
   ```bash
   opsvault heal --runbook rb-pgbouncer-pool-saturation-legacy --json
   opsvault -d /tmp/opsvault-copy.rl heal --all --apply --vault /tmp/vault-copy --json
   ```
7. **`rehearse` — Rehearse patching a drifted config variable inside an explicit transaction:**
   ```bash
   opsvault rehearse --runbook rb-pgbouncer-pool-saturation-legacy --fix-var DB_POOL_MAX=PG_MAX_POOL_SIZE --json
   ```
8. **`scan` — Scan any local Git repo, Compose/Kubernetes manifests, and Markdown docs into a `.rl` store:**
   ```bash
   opsvault scan . -o /tmp/opsvault-scan.rl --json
   ```
9. **`query` — Run Cypher guarded by Relate's planner classifier (`conn.classify()`):**
   ```bash
   opsvault query "MATCH (r:Runbook {drift_status: 'DRIFTED'})-[:GUARDS]->(s:Service) RETURN r.name, s.name LIMIT 20" --json
   ```
10. **`serve` — Launch Relate's single-process Bolt (`7687`), HTTP (`7474`), and MCP (`7475`) server:**
    ```bash
    opsvault serve --bolt 7687 --http 7474 --mcp 7475
    ```

## All 9 MCP Tools (`opsvault-mcp`)

Start the stdio MCP server with `opsvault-mcp` (defaults to `OPSVAULT_DB=data/opsvault.rl` and `OPSVAULT_VAULT=vault`):

| MCP Tool | Purpose | Key Arguments |
| :--- | :--- | :--- |
| `triage_alert_storm` | Collapse storm alerts to root commit + verified runbook | `window_id`, `database` |
| `audit_runbook_drift_tool` | Detect direct and transitive runbook drift at `HEAD` | `service`, `database` |
| `query_ops_graph` | Run read-only Cypher gated by `conn.classify()` | `cypher`, `database` |
| `rehearse_remediation` | Dry-run `REFERENCES_VAR` patch + rollback | `runbook_name`, `old_var`, `new_var`, `database` |
| `heal_drifted_runbook` | Preview (`apply=False`) or commit (`apply=True`) Markdown + graph fix | `runbook_name`, `apply`, `database`, `vault_dir` |
| `ingest_incident_payload` | Scrub secrets, ingest Sentry/Alertmanager/PagerDuty/OTLP, and triage | `payload_json`, `fmt`, `database` |
| `commit_incident_postmortem` | Scrub secrets and commit blameless postmortem + optional Markdown sync | `incident_id`, `root_service`, `commit_sha`, `summary`, `runbook_name`, `explained_services`, `database`, `vault_dir` |
| `scan_local_repository` | Build an isolated `.rl` store from any local Git/Compose/K8s repo | `repo_path`, `output_store` |
| `preflight_deploy_impact` | Simulate blast radius, broken runbooks, and outage deja-vu from flags or unified diff, then roll back | `service`, `rename_var`, `delete_path`, `patch_text`, `summary`, `database` |

## Native Relate Command Extension (`relate run opsvault`)

Install and run the read-only Relate `command` extension (`extensions/opsvault/`):

```bash
relate extension check ./extensions/opsvault
relate extension install opsvault --from ./extensions/opsvault
relate run opsvault -d ./data/opsvault.rl --storm storm-01
relate run opsvault -d ./data/opsvault.rl --mode audit
relate run opsvault -d ./data/opsvault.rl --mode stats
```

## Raw Markdown Vault Queries (`relate`)

Query the Git-tracked Markdown Vault directly in strict read-only mode:

```bash
relate -d ./vault --read-only --json "MATCH (n) RETURN labels(n)[0] AS label, count(*) AS cnt ORDER BY cnt DESC"
relate -d ./vault --read-only --json "MATCH (s:Service)-[:DEPENDS_ON]->+(up:Service) WHERE s.name = 'web-storefront' RETURN DISTINCT up.name LIMIT 20"
```
