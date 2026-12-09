# Judge Evaluation Guide — OpsVault

This guide maps **OpsVault** 1-to-1 against all **five Relate by Neo4j Hackathon judging criteria (`100 points total`)**, linking every claim to exact source files, Relate `1.6.0` primitives, and commands a judge can verify in under three minutes with zero API keys and zero Docker.

---

## 3-Minute Verification Walkthrough

| Time | Command / Surface | What You Will Verify |
| :--- | :--- | :--- |
| **0:00 – 0:45** | Open the live WASM Studio ([`opsvault-olive.vercel.app`](https://opsvault-olive.vercel.app) or `cd web && npm run dev`) and click **`Launch Full Studio`** | Boots `@relate/relate-wasm@1.6.0` client-side. In **`Incidents`**, inspect `INC-101` (`641 → 1` alerts collapsed onto `pgbouncer-primary`), play **`Cascade timeline`** (`Play timeline`), and click **`Page db-sre & mute 6 teams`**. Switch to **`Deploy Checks`** (`PR #1842`) to verify counterfactual blast radius + historical similarity (`Rolled back cleanly`), or click **`Connect your stack`** to compile custom `docker-compose.yml` + `.env` + Markdown runbooks locally in WASM. |
| **0:45 – 1:30** | Test **`Report alert`**, **`Runbooks`** tx repair (`ADR-0775`), **`Service Map`**, & **`Query Console`** (`ADR-0773`) | Click **`Report alert`** -> `Alertmanager` preset -> **`Create & triage incident`** to scrub secrets and open a triaged incident. In **`Runbooks`**, click **`Preview & apply fix`** (`db.begin()` -> broken refs drop -> inspect unified Markdown diff -> **`Cancel`** rolls back or **`Apply update`** commits). In **`Query Console`**, run **`Query execution plan`** (`relate.plan/v1`) and **`Test write-block guard`** (`db.classify()` blocks `DETACH DELETE`). |
| **1:30 – 3:00** | Run `make verify` (or `.venv/bin/pytest -v`, `scripts/benchmark.py`, `relate -d ./vault --read-only ...`, `relate extension check ./extensions/opsvault`) | Confirms `vault/` opens directly as an unbootstrapped Markdown Vault (`ADR-0807`, `422` nodes, zero `.relate*` lockfiles), `data/opsvault.rl` (`372,736 bytes`, `899,461` live engine bytes, embedded `opsvault-sre-graph` ontology) reproduces **95.0%** root-cause accuracy / **93.3%** verified runbook P@1 / **0.0%** drifted poison rate across **120 cases** (**1.22 ms** median, **6.469 ms** p95 on local reference run), `extensions/opsvault` passes `protocol 2025-06-18` MCP check, and all 43 Python + 11 Vitest WASM tests + Vite build pass. |

---

## Criterion-by-Criterion Rubric Map (100 Points)

### 1. Relate and Connected Context (30 Points)
- **Dual Relate Persistence & Self-Describing Ontology (`ADR-0649` + `ADR-0807` + `relate clone` + `db.ontology`):**
  - [`vault/ontology.yaml`](vault/ontology.yaml) declares all 7 node labels (`422` nodes), 11 relationship types (`651` edges), `RANGE` indexes, and `FULLTEXT` index under `ontology-graph-spec/1.1.0`.
  - `relate -d ./vault --read-only --json "MATCH (n) RETURN count(n) AS total_nodes"` queries the Markdown files directly with zero `.relate/` lockfiles.
  - `relate clone ./vault ./data/opsvault.rl --to-snapshot-format parquet` packs the vault into a `364 KiB` (`372,736 bytes`) single-file store (`388,773 bytes` for [`web/public/opsvault-seed.json`](web/public/opsvault-seed.json)), running in **`899,461 bytes` (`~878 KiB`, `< 1 MiB`)** of live engine memory (`memory_usage_bytes`).
  - [`scripts/build_store.py`](scripts/build_store.py) embeds `vault/ontology.yaml` directly into `data/opsvault.rl` via `CALL db.ontology.set($yaml)` (`preview='ontology'`), verifiable with `RELATE_PREVIEW=ontology relate --json -d ./data/opsvault.rl "CALL db.ontology.get('json')"` (`embedded_ontology_id: "opsvault-sre-graph"`).
- **Native Relate CLI Command Extension (`extensions/opsvault/`):**
  - Read-only Python 3 stdlib extension (`protocol: "2025-06-18"`, calls only `read_cypher` and `report_output`) validated by `relate extension check ./extensions/opsvault` and runnable via `relate run opsvault -d ./data/opsvault.rl` (`--storm storm-01`, `--mode audit`, `--mode stats`).
- **Pre-Filtered `VECTOR INDEX ... WHERE` + Hybrid `FULLTEXT INDEX` + Cypher 25 `->*`:**
  - [`src/opsvault/triage.py`](src/opsvault/triage.py) collapses downstream alerts with `-[:DEPENDS_ON]->*` and quarantines drifted runbooks *inside* `SEARCH r IN (VECTOR INDEX runbook_embed ... WHERE r.drift_status = 'VERIFIED')`.
- **Planner Gate (`ADR-0773`) & Explicit Transactions (`ADR-0775`):**
  - [`src/opsvault/db.py`](src/opsvault/db.py) enforces `conn.classify()` read-only gating and `begin`/`rollback`/`commit` (`relate:<n>` bookmarks).
- **Zero-Install Browser WASM (`@relate/relate-wasm@1.6.0`) & `serve` Interop:**
  - [`web/src/lib/relateEngine.ts`](web/src/lib/relateEngine.ts) runs bit-exact 64-D embeddings, `VECTOR INDEX`, `PROFILE` (`relate.plan/v1`), `db.classify()`, and `db.begin()`/`rollback()`/`commit()` in-browser; `opsvault serve` exposes Bolt + HTTP + streamable MCP.

### 2. Functionality and Completeness (25 Points)
- **10-Command CLI (`opsvault`, [`src/opsvault/cli.py`](src/opsvault/cli.py)):** `stats` (reports `memory_usage_bytes` and `embedded_ontology_id`), `triage`, `audit-drift` (`--ci`), `preflight` (counterfactual transaction blast radius + `incident_embed` similarity from flags or `--patch` / `--git-diff` / `--ci` with automatic graph service discovery), `ingest`, `heal` (`--apply` / dry-run diff), `rehearse`, `scan` (Git + Docker Compose + Kubernetes manifests), `query`, `serve`.
- **9-Tool MCP Server (`opsvault-mcp`, [`src/opsvault/mcp_server.py`](src/opsvault/mcp_server.py)):** exposes `triage_alert_storm`, `audit_runbook_drift_tool`, `query_ops_graph`, `rehearse_remediation`, `heal_drifted_runbook`, `ingest_incident_payload`, `commit_incident_postmortem`, `scan_local_repository`, and `preflight_deploy_impact` (supporting `patch_text` unified diffs with optional `service`), paired with [`.agents/skills/opsvault/SKILL.md`](.agents/skills/opsvault/SKILL.md).
- **5-Workspace Browser Studio ([`web/src/App.tsx`](web/src/App.tsx)):** `Incidents`, `Deploy Checks`, `Runbooks`, `Service Map`, `Query Console`, plus 4 modals (`ReportAlertModal`, `ConnectStackModal`, `CommandPaletteModal`, `AboutOverviewModal`).
- **Automated Verification:** 43 Python `pytest` tests ([`tests/`](tests/)) + 11 TypeScript `vitest` WASM tests ([`web/src/lib/__tests__/relateWasm.test.ts`](web/src/lib/__tests__/relateWasm.test.ts)) + GitHub Actions CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

### 3. Usefulness (20 Points)
- **Real Telemetry & Infrastructure Formats:** [`src/opsvault/ingestors.py`](src/opsvault/ingestors.py) ingests **Sentry exception stacktraces**, **Prometheus Alertmanager v4 webhooks**, **PagerDuty v2**, and **OpenTelemetry (`OTLP`) traces** ([`examples/payloads/`](examples/payloads/)), scrubbing DSNs/JWTs pre-WAL via [`src/opsvault/scrubber.py`](src/opsvault/scrubber.py).
- **Quantified Improvement Over Flat RAG:** [`docs/EVIDENCE.md`](docs/EVIDENCE.md) documents 120 held-out cases across 4 tiers (`93.3%` vs. `50.0%` P@1, `0.0%` vs. `33.3%` drifted poison rate, `1.22 ms` median / `6.469 ms` p95 hardware-dependent local timing) with 0.0% drifted-runbook execution across all four operational categories.

### 4. Documentation and Reproducibility (15 Points)
- Exact Relate template sections in [`README.md`](README.md) (`Use case`, `How it uses Relate`, `Setup and run`, `Where the data lives`), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/DISCLOSURE.md`](docs/DISCLOSURE.md) (covering both prior `contextOps` regex patterns and AI-assisted development per Official Rules Section 3), and one-command `make verify`.

### 5. Creativity (10 Points)
- **Self-Healing Markdown Vault:** [`src/opsvault/healer.py`](src/opsvault/healer.py) rehearses edge rewiring inside a Relate transaction, emits a unified `.md` + YAML `[[wikilink]]` diff, and commits bidirectionally to both `.rl` and `vault/Runbook/*.md`.
- **Pre-Deploy Counterfactual Blast Radius + Unified Diff PR Gate:** [`src/opsvault/preflight.py`](src/opsvault/preflight.py) (`parse_unified_diff_for_preflight`) and **`Deploy Checks`** simulate risky var renames and deleted code paths from flags or real `.patch` / `git diff` hunks ([`examples/patches/`](examples/patches/)) inside an uncommitted Relate transaction, resolve owning services directly from the graph when omitted from the diff (`pr_1849_valkey_delete.patch` -> `session-redis`), surface `incident_embed` historical twins, and roll back cleanly.
- **Zero-Install BYO Stack WASM Compiler & Interactive Cascade Timeline:** [`web/src/lib/byoCompiler.ts`](web/src/lib/byoCompiler.ts) compiles pasted `docker-compose.yml` + `.env` + runbooks straight into a browser `RelateDb`, while [`web/src/components/OutageReplayBar.tsx`](web/src/components/OutageReplayBar.tsx) replays multi-hop alert propagation wave-by-wave and highlights collateral teams spared a 3 AM page.

---

## Copy-Paste Local Verification Commands

```bash
.venv/bin/opsvault stats --json
.venv/bin/opsvault triage --storm storm-01
cp data/opsvault.rl /tmp/opsvault-judge.rl && .venv/bin/opsvault -d /tmp/opsvault-judge.rl ingest examples/payloads/sentry_pg_pool_exception.json && rm -f /tmp/opsvault-judge.rl
.venv/bin/opsvault audit-drift
.venv/bin/opsvault preflight --patch examples/patches/pr_1842_jwks_rename.patch
.venv/bin/opsvault preflight --patch examples/patches/pr_1849_valkey_delete.patch
.venv/bin/opsvault heal --runbook rb-pgbouncer-pool-saturation-legacy
.venv/bin/opsvault rehearse --runbook rb-pgbouncer-pool-saturation-legacy --fix-var DB_POOL_MAX=PG_MAX_POOL_SIZE
.venv/bin/opsvault query "MATCH (n) DETACH DELETE n"
.venv/bin/opsvault scan . -o /tmp/opsvault-judge-scan.rl --json && rm -f /tmp/opsvault-judge-scan.rl
relate extension check ./extensions/opsvault
RELATE_PREVIEW=ontology relate --json -d ./data/opsvault.rl "CALL db.ontology.get('json')"
make verify
```
