<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/banner-light.svg">
  <img alt="OpsVault: Embedded Markdown-Vault and Causal Graph Engine for SRE Alert Storms and Runbook Drift" src="assets/banner-light.svg" width="100%">
</picture>

<br>

[![License: MIT](https://img.shields.io/badge/license-MIT-10B981.svg)](LICENSE)
[![Relate 1.6.0](https://img.shields.io/badge/Relate-v1.6.0-0EA5E9.svg)](https://relatedb.ai/)
[![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-334155.svg)](pyproject.toml)
[![WASM Demo](https://img.shields.io/badge/WASM-%40relate%2Frelate--wasm-10B981.svg)](https://opsvault-olive.vercel.app)
[![MCP Server](https://img.shields.io/badge/MCP-opsvault--mcp-0EA5E9.svg)](src/opsvault/mcp_server.py)

<p>
  <a href="https://opsvault-olive.vercel.app"><strong>Live WASM Studio</strong></a> ·
  <a href="#60-second-quick-verify"><strong>60s Quick Verify</strong></a> ·
  <a href="#use-case"><strong>Use Case</strong></a> ·
  <a href="#how-it-uses-relate"><strong>How It Uses Relate</strong></a> ·
  <a href="#evaluation--benchmark"><strong>120-Case Benchmark</strong></a> ·
  <a href="#setup-and-run"><strong>Setup &amp; Run</strong></a> ·
  <a href="#where-the-data-lives"><strong>Where Data Lives</strong></a> ·
  <a href="JUDGING.md"><strong>Judging Guide</strong></a> ·
  <a href="docs/ARCHITECTURE.md"><strong>Architecture</strong></a> ·
  <a href="docs/DISCLOSURE.md"><strong>Disclosure</strong></a>
</p>

</div>

**OpsVault** is an embedded Markdown-Vault and causal graph triage engine for SRE alert storms and runbook drift — achieving **95.0%** root-cause attribution and **93.3%** verified runbook Precision@1 (**0.0%** drifted-runbook poison rate) in **1.22 ms** median latency across 120 held-out outage cases, powered by **Relate (`1.6.0`)**.

---

## 60-Second Quick Verify

Try the live WebAssembly studio with zero install, or verify every store, test, and benchmark locally in one command:

```bash
git clone https://github.com/Sreejesh06/opsvault.git
cd opsvault
make verify
```

`make verify` auto-bootstraps `.venv` and `web/node_modules` if absent, then runs:
1. **43 Python tests** (`pytest -v`, including store parity, planner safety gate, drift, healer, unified-diff preflight, native Relate extension protocol, and 9-tool MCP registry).
2. **120-case offline benchmark** (`scripts/benchmark.py` against `data/opsvault.rl`).
3. **Direct `relate` CLI & extension checks** on both the raw Markdown Vault (`relate -d ./vault --read-only`), compiled store (`data/opsvault.rl`), and native command extension (`relate extension check ./extensions/opsvault`).
4. **11 browser WASM Vitest tests + Vite production build** (`cd web && npm test && npm run build`).

### 60-Second Browser Tour (`https://opsvault-olive.vercel.app`)

1. Open [https://opsvault-olive.vercel.app](https://opsvault-olive.vercel.app) and click **Launch Full Studio**.
2. **`Incidents`:** Inspect `INC-101` (`641 → 1` alerts collapsed onto `pgbouncer-primary`), step through the **`Cascade timeline`** (`Play timeline`), and click **`Page db-sre & mute 6 teams`**.
3. **`Deploy Checks`:** Select **`PR #1842`** (`jwks-rotator`), verify `AUTH_KEYSET_REFRESH_SEC -> OIDC_RING_TTL_MS` is caught before merge with `Rolled back cleanly`, and click **`Open & fix`** on any broken runbook.
4. **`Runbooks`:** Click **`Preview & apply fix`** to open a Relate transaction (`db.begin()`), inspect the unified Markdown diff, then **`Cancel`** (`db.rollback()`) or **`Apply update`** (`db.commit()`).
5. **`Service Map` & `Query Console`:** Toggle `Service coverage` / `Full dependency mesh` in `Service Map`, then open **`Query Console`** and click **`Test write-block guard`** to see `db.classify()` block `DETACH DELETE` before execution.
6. Click **`Connect your stack`** (or **`Report alert`**) to compile your own `docker-compose.yml` + `.env` + Markdown runbooks or ingest a Sentry/Alertmanager/PagerDuty/OTLP payload in-browser.

---

## Use case

When an upstream deploy breaks in production, flat vector RAG and alert-volume monitoring fail SREs in two compounding ways:

1. **Cascading Alert Storms Hide the Root Commit:** A breaking deploy to `pgbouncer-primary` or `jwks-rotator` floods `edge-envoy`, `web-storefront`, `checkout-orchestrator`, and `payment-gateway` with hundreds of downstream alerts. Flat monitoring blames the noisy symptom service instead of the upstream culprit commit.
2. **Drifted Runbooks Poison Vector RAG:** When a refactor renames `DB_POOL_MAX -> PG_MAX_POOL_SIZE` or deletes `src/pool/knex_client.ts`, flat vector similarity still ranks the deprecated `-legacy` runbook #1 because its symptom keywords match closely — handing responders broken commands during an outage.

**OpsVault** connects `Alert -> Service -[:DEPENDS_ON]->* Service <-[:DEPLOYED_TO]- Commit -> CodePath / ConfigVar <- Runbook <- Incident` inside Relate, quarantining drifted runbooks *inside* Relate's `VECTOR INDEX` scan, collapsing alert storms and Sentry/OTLP stacktraces onto the single culprit commit, gating breaking PR diffs before merge, and generating verified self-healing Markdown diffs.

### Closed-Loop Transactional Graph Architecture

```mermaid
flowchart LR
    P1["1. Pre-Merge Counterfactual PR Gate<br/>git diff / .patch -> db.begin()<br/>Graph-resolve Service -> Blast Radius + Drift<br/>db.rollback() (Rolled Back: True)"]
    P2["2. 03:00 AM Cypher 25 Collapse &amp; ANN Quarantine<br/>641 Alerts -> -[:DEPENDS_ON]->* Root Commit<br/>VECTOR INDEX ... WHERE drift_status = 'VERIFIED'<br/>0.0% Drifted Poison Rate (1.22 ms median)"]
    P3["3. Post-Incident Self-Healing Markdown Vault<br/>healer.py rewires edges in db.begin()<br/>Emits unified .md diff -> db.commit()<br/>Syncs data/opsvault.rl &amp; vault/*.md"]

    P1 -->|"CI Guard (exit 1 on BLOCK)"| P2
    P2 -->|"Verified Triage &amp; Postmortem"| P3
    P3 -->|"Updated Graph &amp; Verified Runbooks"| P1
```

---

## How it uses Relate

- **Mode:** Dual persistent store — **Directory (`vault/` Markdown-Vault)** + **Single File (`data/opsvault.rl`)** + **Native Command Extension (`extensions/opsvault/`)** + **Browser WASM (`@relate/relate-wasm@1.6.0`)**
- **Why this mode:**
  - `vault/` uses Relate's Markdown snapshot codec + [`vault/ontology.yaml`](vault/ontology.yaml) (`ADR-0649`, `ADR-0807`) so runbooks and postmortems live as git-diffable `.md` files with YAML `[[wikilink]]` relationships and open directly via `relate -d ./vault --read-only` or `opsvault -d ./vault` with zero sidecar lockfiles.
  - `data/opsvault.rl` (`364 KiB` / `372,736 bytes`) is compiled from `vault/` via `relate clone ./vault ./data/opsvault.rl --to-snapshot-format parquet`, embeds its own schema (`CALL db.ontology.set($yaml)` -> `opsvault-sre-graph`), runs in **`899,461 bytes` (`< 1 MiB`)** of live Relate engine memory (`memory_usage_bytes`), and carries pre-filtered `VECTOR INDEX` + `FULLTEXT INDEX` + `RANGE` indexes so CLI commands, `relate run opsvault`, `opsvault-mcp`, and benchmarks run in-process right after `git clone`.
  - `web/` runs `@relate/relate-wasm@1.6.0` client-side across a **Landing Page + 5-Workspace Incident Triage Studio** (`Incidents`, `Deploy Checks`, `Runbooks`, `Service Map`, `Query Console`) and **4 modals** (`Report or paste alert`, `Connect your own service stack`, `Command palette`, `About OpsVault & 120-Incident Benchmark`), executing `VECTOR INDEX`, `PROFILE` (`relate.plan/v1`), `db.classify()`, `db.begin()`/`rollback()`/`commit()`, and client-side Docker Compose compilation with zero backend.
- **What the graph models:**
  - **7 Node Labels (`422` nodes):** `Service` (`36`), `Runbook` (`72` — `56 VERIFIED`, `16 DRIFTED`), `Commit` (`120`), `CodePath` (`52`), `ConfigVar` (`52`), `Incident` (`40`), `Alert` (`50` coalescing `2,000+` storm occurrences across `10` storm windows).
  - **11 Relationship Types (`651` edges):** `DEPENDS_ON` (`71`), `GUARDS` (`72`), `REFERENCES_PATH` (`72`), `REFERENCES_VAR` (`72`), `DEPLOYED_TO` (`120`), `TOUCHED_PATH` (`32`), `CHANGED_VAR` (`42`), `CAUSED_BY` (`40`), `RESOLVED_WITH` (`40`), `IMPACTED_SERVICE` (`40`), `FIRED_ON` (`50`).

### Why Embedded Relate 1.6 Is Essential

| Architectural Requirement | Why Embedded Relate 1.6 Solves It | Verified Proof in OpsVault |
| :--- | :--- | :--- |
| **3 AM Cluster-Down Survivability & Sub-MiB Footprint** | When production databases or control planes are failing at 3:00 AM, incident triage cannot depend on an external graph cluster or API keys; Relate runs embedded in-process and in browser WebAssembly. | `data/opsvault.rl` is `372,736 bytes` (`364 KiB`), live engine footprint is **`899,461 bytes` (`~878 KiB`, `< 1 MiB`)**, and [`web/`](web/) runs `@relate/relate-wasm@1.6.0` with zero backend. |
| **Index-Time `VECTOR INDEX ... WHERE` Quarantine** | Post-filtering vector search allows drifted docs to fill `LIMIT k` before filtering; Relate evaluates `WHERE r.drift_status = 'VERIFIED'` *inside* the ANN scan itself. | **`0.0%` (`0 / 120`)** drifted-runbook poison rate and **`93.3%`** verified P@1 across 120 cases (vs. `33.3%` poison / `50.0%` P@1 for unfiltered Flat Vector RAG). |
| **Counterfactual MVCC `BEGIN` / `ROLLBACK` Transactions** | PR gates and runbook fixes need real Cypher impact analysis without mutating the baseline graph; Relate's explicit MVCC transactions isolate hypothetical commits and diff rewires, then roll back cleanly. | `opsvault preflight --patch` and `--git-diff` inject diff hunks in `db.begin()`, compute blast radius + `incident_embed` similarity, and guarantee `db.rollback()` (`Rolled Back: True`). |
| **5 Native Relate Surfaces from 1 Embedded Ontology** | Calling `CALL db.ontology.set($yaml)` / `CALL db.ontology.get()` makes `data/opsvault.rl` self-describing (`opsvault-sre-graph`), powering five synchronized surfaces from one schema. | 1) Git Markdown [`vault/`](vault/), 2) single `.rl` store, 3) native CLI extension ([`extensions/opsvault/`](extensions/opsvault/), `relate run opsvault`), 4) 9-tool MCP server ([`opsvault-mcp`](src/opsvault/mcp_server.py)), and 5) 5-workspace WASM Studio. |

| Relate 1.6 Feature | How OpsVault Uses It | Source |
| :--- | :--- | :--- |
| **Markdown Vault + Embedded `ontology.yaml`** (`ADR-0649`, `ADR-0807`) | Git-tracked `.md` runbooks/incidents open via `relate -d ./vault --read-only`; `data/opsvault.rl` embeds `opsvault-sre-graph` via `CALL db.ontology.set` / `db.ontology.get` | [`vault/ontology.yaml`](vault/ontology.yaml), [`scripts/build_store.py`](scripts/build_store.py) |
| **`relate clone` Single-File `.rl`** | Compiles `vault/` into portable Parquet-backed `data/opsvault.rl` (`364 KiB`) | [`data/opsvault.rl`](data/opsvault.rl) |
| **Native Relate CLI Extension (`protocol: 2025-06-18`)** | Read-only stdlib extension (`read_cypher` + `report_output`) runs directly via `relate run opsvault` (`triage`, `audit`, `stats`) | [`extensions/opsvault/`](extensions/opsvault/README.md) |
| **Pre-Filtered `VECTOR INDEX ... WHERE`** | Excludes `DRIFTED` runbooks *inside* the ANN scan (`WHERE r.drift_status = 'VERIFIED'`) | [`src/opsvault/triage.py`](src/opsvault/triage.py) |
| **`FULLTEXT INDEX` + Hybrid `SEARCH`** | Combines `runbook_fts` keyword recall with bit-exact 64-D FNV-1a vectors | [`src/opsvault/embeddings.py`](src/opsvault/embeddings.py) |
| **Cypher 25 Quantified Paths (`->*`)** | Collapses multi-hop downstream alert storms & OTLP traces onto culprit commits | [`src/opsvault/triage.py`](src/opsvault/triage.py), [`src/opsvault/ingestors.py`](src/opsvault/ingestors.py) |
| **Planner Gate (`conn.classify()`, `ADR-0773`)** | Blocks writes (`query_type != 'r'`) including `PROFILE CREATE` before execution | [`src/opsvault/db.py`](src/opsvault/db.py) |
| **Explicit Transactions (`ADR-0775`)** | Rehearses edge rewiring and counterfactual `git diff` / `.patch` preflight checks (`rollback()`), emits `.md` diffs, and commits with `relate:<n>` bookmarks | [`src/opsvault/healer.py`](src/opsvault/healer.py), [`src/opsvault/preflight.py`](src/opsvault/preflight.py) |
| **Browser WASM + `PROFILE` Plans + `serve`** | Client-side 5-workspace Studio (`@relate/relate-wasm@1.6.0`), BYO Stack compiler, `relate.plan/v1` tree, Bolt/HTTP/MCP server | [`web/src/lib/relateEngine.ts`](web/src/lib/relateEngine.ts), [`web/src/lib/byoCompiler.ts`](web/src/lib/byoCompiler.ts) |

### Terminal Proof: Graph-Resolved PR Gate & Native Relate Extension

[`examples/patches/pr_1849_valkey_delete.patch`](examples/patches/pr_1849_valkey_delete.patch) deletes `src/cache/valkey_glide.ts` with **no service name in the diff** — OpsVault automatically resolves `session-redis` (`cache-sre`) from `Runbook-[:GUARDS]->Service`, detects broken runbook `rb-redis-cluster-timeout-v2` inside an uncommitted Relate transaction, and rolls back cleanly:

```text
$ .venv/bin/opsvault preflight --patch examples/patches/pr_1849_valkey_delete.patch
Preflight Verdict: BLOCK_DRIFT_AND_HIGH_BLAST
Service: session-redis (resolved via runbook_code_path) | Owner: cache-sre
Deploy breaks 1 runbook verification check(s) across 17 downstream service(s) including 3 edge service(s).
Blast Radius: 17 downstream service(s) | Edge Exposed: 3 | Collateral Teams: 12 | Rolled Back: True (52.35 ms)

$ relate run opsvault -d ./data/opsvault.rl --storm storm-01
opsvault triage [storm-01] -> root cause: pgbouncer-primary (commit c112a90 by d.okafor)
collapsed 641 alerts across 7/7 services (coverage=100%, max_hops=3)
VERIFIED runbook: rb-pgbouncer-pool-saturation-v2 (guards pgbouncer-primary) — PgBouncer Pool Exhaustion (Patroni / PgBouncer v2)
DRIFTED trap(s) quarantined: rb-pgbouncer-pool-saturation-legacy (pgbouncer-primary), rb-checkout-threadpool-v1 (checkout-orchestrator), rb-ledger-migration-lock-v1 (ledger-writer)
```

---

## Evaluation & benchmark

Reproduced offline against `data/opsvault.rl` across **120 held-out outage cases** (`30` alert storms, `30` drifted-runbook traps, `30` stacktrace/trace cases, `30` adversarial ambiguous cases) — see [`docs/EVIDENCE.md`](docs/EVIDENCE.md):

| Strategy | Root-Cause Service Accuracy | Verified Runbook Precision@1 | Drifted Runbook Poison Rate | Median Latency | p95 Latency |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Flat Vector RAG (Unfiltered)** | 72.5% | 50.0% | 33.3% | 0.74 ms | 1.472 ms |
| **Lexical Full-Text (Unfiltered)** | 75.0% | 54.2% | 35.8% | 0.32 ms | 0.727 ms |
| **OpsVault (Relate 1.6 Hybrid + Graph)** | **95.0%** | **93.3%** | **0.0%** | **1.22 ms** | **6.469 ms** |

*Accuracy, Precision@1, and poison rates are deterministic across runs; latencies are local in-process measurements (`scripts/benchmark.py`).*

---

## Setup and run

OpsVault runs **100% locally with zero Docker and zero API keys**. Optional LLM-authored postmortem summaries can be enabled by copying [`.env.example`](.env.example) to `.env` and supplying your own `GEMINI_API_KEY` (`GEMINI_MODEL=gemini-2.5-flash`) or `OPENAI_API_KEY` (`OPENAI_MODEL=gpt-4o-mini`); when unset, deterministic templates are used.

### Prerequisites

- Python `3.11+` (`uv` recommended, or standard `python3 -m venv`)
- [Relate CLI `v1.6.0`](https://relatedb.ai/docs/get-started/install/) (`curl -sSfL https://relatedb.ai/install.sh | bash`) — optional for `make verify`, required for `relate` CLI and `opsvault serve`
- Node.js `20+` (for the browser WASM Studio)

### 1. Install & run the 10-command CLI

```bash
git clone https://github.com/Sreejesh06/opsvault.git
cd opsvault

uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -e ".[dev]"

# Inspect graph inventory, live engine memory_usage_bytes (899,461), and embedded_ontology_id (opsvault-sre-graph)
.venv/bin/opsvault stats

# Triage a cascading alert storm and quarantine drifted runbooks
.venv/bin/opsvault triage --storm storm-01

# Ingest Sentry/Alertmanager/PagerDuty/OTLP JSON on an isolated copy (keeps repo store intact)
cp data/opsvault.rl /tmp/opsvault-demo.rl
.venv/bin/opsvault -d /tmp/opsvault-demo.rl ingest examples/payloads/sentry_pg_pool_exception.json
rm -f /tmp/opsvault-demo.rl

# Audit direct and multi-hop transitive runbook drift (CI gate mode: --ci)
.venv/bin/opsvault audit-drift

# Simulate a deploy/env rename or unified git diff in an uncommitted Relate transaction (preflight + rollback)
.venv/bin/opsvault preflight --service jwks-rotator --rename-var AUTH_KEYSET_REFRESH_SEC=OIDC_RING_TTL_MS --summary "Rename JWKS TTL"
.venv/bin/opsvault preflight --patch examples/patches/pr_1842_jwks_rename.patch
.venv/bin/opsvault preflight --patch examples/patches/pr_1849_valkey_delete.patch --ci
.venv/bin/opsvault preflight --git-diff HEAD --json

# Dry-run self-healing diff for a drifted runbook (emits unified Markdown diff + rollback)
.venv/bin/opsvault heal --runbook rb-pgbouncer-pool-saturation-legacy

# Rehearse a REFERENCES_VAR patch inside an explicit transaction (rollback)
.venv/bin/opsvault rehearse --runbook rb-pgbouncer-pool-saturation-legacy --fix-var DB_POOL_MAX=PG_MAX_POOL_SIZE

# Verify Relate's planner read-only safety gate blocks writes (exits 2 cleanly)
.venv/bin/opsvault query "MATCH (n) DETACH DELETE n"

# Scan any real local Git + Docker Compose + Kubernetes repo into a .rl store
.venv/bin/opsvault scan . -o /tmp/self-scan.rl --json
rm -f /tmp/self-scan.rl

# Run full verification suite
make verify
```

### 2. Query both stores & run the native Relate command extension (`relate` CLI)

```bash
# Verify and install the read-only Relate command extension (protocol 2025-06-18)
relate extension check ./extensions/opsvault
relate extension install opsvault --from ./extensions/opsvault
relate run opsvault -d ./data/opsvault.rl --storm storm-01
relate run opsvault -d ./data/opsvault.rl --mode audit
relate run opsvault -d ./data/opsvault.rl --mode stats

# Inspect the self-describing ontology embedded inside data/opsvault.rl
RELATE_PREVIEW=ontology relate --json -d ./data/opsvault.rl "CALL db.ontology.get('json')"

# Query the git-tracked Markdown Vault directly in read-only mode (ADR-0807, zero sidecars)
relate -d ./vault --read-only --json "MATCH (r:Runbook {drift_status: 'DRIFTED'})-[:GUARDS]->(s:Service) RETURN r.name, s.name LIMIT 20"

# Open the raw Markdown Vault directly with OpsVault's Python engine in engine-enforced read-only mode (ADR-0136 / ADR-0807)
.venv/bin/opsvault -d ./vault triage --storm storm-01

# Query the compiled single-file .rl store with SEARCH
relate --json -d ./data/opsvault.rl "MATCH (r:Runbook) SEARCH r IN (FULLTEXT INDEX runbook_fts FOR 'pg_stat_activity' LIMIT 3) SCORE AS s RETURN r.name, r.drift_status, s"
```

### 3. Launch the browser WASM Studio locally (`@relate/relate-wasm@1.6.0`)

```bash
cd web
npm install
npm test
npm run dev
```

### 4. Configure the 9-tool MCP server (`opsvault-mcp`) or `opsvault serve`

Add `opsvault-mcp` to Claude Code, Cursor, Codex, or Gemini CLI (stdio transport) and pair with [`.agents/skills/opsvault/SKILL.md`](.agents/skills/opsvault/SKILL.md):

```json
{
  "mcpServers": {
    "opsvault": {
      "command": "/absolute/path/to/opsvault/.venv/bin/opsvault-mcp",
      "env": {
        "OPSVAULT_DB": "/absolute/path/to/opsvault/data/opsvault.rl",
        "OPSVAULT_VAULT": "/absolute/path/to/opsvault/vault"
      }
    }
  }
}
```

Or launch Relate's single-process Bolt (`7687`), HTTP (`7474`), and streamable HTTP MCP (`7475`) server:

```bash
.venv/bin/opsvault serve --bolt 7687 --http 7474 --mcp 7475
```

---

## Where the data lives

- **Markdown Vault (Directory Mode):** [`vault/`](vault/) (`Service/`, `Runbook/`, `Commit/`, `CodePath/`, `ConfigVar/`, `Incident/`, `Alert/` + [`vault/ontology.yaml`](vault/ontology.yaml))
- **Compiled Single-File Store:** [`data/opsvault.rl`](data/opsvault.rl) (`364 KiB` / `372,736 bytes` Parquet/WAL bundle with `runbook_embed`, `incident_embed`, and `runbook_fts` indexes + embedded `opsvault-sre-graph` ontology)
- **Native Relate Command Extension:** [`extensions/opsvault/`](extensions/opsvault/README.md) (`extension.json`, `opsvault_ext.py`)
- **Sample Telemetry Payloads & PR Patches:** [`examples/payloads/`](examples/payloads/) & [`examples/patches/`](examples/patches/) (`pr_1842_jwks_rename.patch`, `pr_1849_valkey_delete.patch`)
- **Benchmark Cases & Evidence:** [`data/benchmark_cases.json`](data/benchmark_cases.json) & [`docs/EVIDENCE.md`](docs/EVIDENCE.md)
- **Browser WASM Seed:** [`web/public/opsvault-seed.json`](web/public/opsvault-seed.json) (`388,773 bytes`)

---

## Prior work & AI disclosure

Parts of the regex-based secret scrubbing ([`src/opsvault/scrubber.py`](src/opsvault/scrubber.py)) and Markdown file/env-var reference extraction ([`src/opsvault/scanner.py`](src/opsvault/scanner.py)) adapt patterns from my earlier MIT-licensed project [`Sreejesh06/contextOps`](https://github.com/Sreejesh06/contextOps). All Relate database integration, `vault/ontology.yaml` Markdown-Vault schema, embedded `db.ontology.set` store compilation, `data/opsvault.rl` dataset, pre-filtered `VECTOR INDEX` + Cypher 25 storm collapse engine, `conn.classify()` gate, transactional self-healing & unified-diff preflight simulator, native Relate command extension (`extensions/opsvault/`), real payload ingestors, 9-tool MCP server, 120-case benchmark, and `@relate/relate-wasm` Studio were built fresh during the contest period. AI coding assistants were used during the contest period to accelerate code drafting, test generation, and documentation review; all code, Relate queries, and `make verify` checks were reviewed and validated by the author. See [`docs/DISCLOSURE.md`](docs/DISCLOSURE.md).

OpsVault is an independent open-source project built on Relate by Neo4j and is not affiliated with or endorsed by Neo4j, Inc.
