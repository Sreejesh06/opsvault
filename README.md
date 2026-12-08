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
[![WASM Demo](https://img.shields.io/badge/WASM-%40relate%2Frelate--wasm-10B981.svg)](https://sreejesh06.github.io/opsvault/)
[![MCP Server](https://img.shields.io/badge/MCP-opsvault--mcp-0EA5E9.svg)](src/opsvault/mcp_server.py)

<p>
  <a href="https://sreejesh06.github.io/opsvault/"><strong>Live WASM War Room</strong></a> ·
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

**OpsVault** is an embedded Markdown-Vault and causal graph engine for SRE alert storms and runbook drift — achieving **95.0%** root-cause attribution and **93.3%** safe runbook precision@1 (**0.0%** drifted-runbook poison rate) in **1.23 ms** median latency across 120 held-out outage cases, powered by **Relate by Neo4j (`1.6.0`)**.

---

## Use case

When an upstream deploy breaks in production, flat vector RAG and alert-volume monitoring fail SREs in two compounding ways:

1. **Cascading Alert Storms Hide the Root Commit:** A breaking deploy to `pgbouncer-primary` or `jwks-rotator` floods `edge-envoy`, `web-storefront`, `checkout-orchestrator`, and `payment-gateway` with hundreds of downstream alerts. Flat monitoring blames the noisy symptom service instead of the upstream culprit commit.
2. **Drifted Runbooks Poison Vector RAG:** When a refactor renames `DB_POOL_MAX -> PG_MAX_POOL_SIZE` or deletes `src/pool/knex_client.ts`, flat vector similarity still ranks the deprecated `-legacy` runbook #1 because its symptom keywords match closely — handing responders broken commands during an outage.

**OpsVault** connects `Alert -> Service -[:DEPENDS_ON]->* Service <-[:DEPLOYED_TO]- Commit -> CodePath / ConfigVar <- Runbook <- Incident` inside Relate, quarantining drifted runbooks *inside* Relate's `VECTOR INDEX` scan, collapsing alert storms and Sentry/OTLP stacktraces onto the single culprit commit, and generating verified self-healing Markdown diffs.

---

## How it uses Relate

- **Mode:** Dual persistent store — **Directory (`vault/` Markdown-Vault)** + **Single File (`data/opsvault.rl`)** + **Browser WASM (`@relate/relate-wasm@1.6.0`)**
- **Why this mode:**
  - `vault/` uses Relate's Markdown snapshot codec + [`vault/ontology.yaml`](vault/ontology.yaml) (`ADR-0649`, `ADR-0807`) so runbooks and postmortems live as git-diffable `.md` files with YAML `[[wikilink]]` relationships and open immediately via `relate -d ./vault --read-only` with zero sidecar files.
  - `data/opsvault.rl` is compiled from `vault/` via `relate clone ./vault ./data/opsvault.rl --to-snapshot-format parquet` and indexed with pre-filtered `VECTOR INDEX` + `FULLTEXT INDEX` so CLI tools, agents (`opsvault-mcp`), and judges run `< 2 ms` in-process queries right after `git clone`.
  - `web/` runs `@relate/relate-wasm@1.6.0` client-side across **7 interactive tabs** so judges can replay the **03:14 AM Incident Flight Recorder & On-Call Sleep Ledger**, run counterfactual **Pre-Deploy Blast-Radius & Historical Outage Deja-Vu** checks (`db.begin()` -> `rollback()` + `incident_embed`), compile their own `docker-compose.yml` + `.env` + runbooks in the **Zero-Install BYO Stack WASM Compiler**, ingest Sentry/Alertmanager/OTLP payloads, inspect `PROFILE` (`relate.plan/v1`) query plans, and test `db.classify()` with zero install.
- **What the graph models:**
  - **7 Node Labels (`422` nodes):** `Service` (`36`), `Runbook` (`72` — `56 VERIFIED`, `16 DRIFTED`), `Commit` (`120`), `CodePath` (`52`), `ConfigVar` (`52`), `Incident` (`40`), `Alert` (`50` coalescing `2,000+` storm occurrences).
  - **11 Relationship Types (`651` edges):** `DEPENDS_ON`, `GUARDS`, `REFERENCES_PATH`, `REFERENCES_VAR`, `DEPLOYED_TO`, `TOUCHED_PATH`, `CHANGED_VAR`, `CAUSED_BY`, `RESOLVED_WITH`, `IMPACTED_SERVICE`, `FIRED_ON`.

| Relate 1.6 Feature | How OpsVault Uses It | Source |
| :--- | :--- | :--- |
| **Markdown Vault + `ontology.yaml`** (`ADR-0649`, `ADR-0807`) | Git-tracked `.md` runbooks/incidents open directly via `relate -d ./vault --read-only` | [`vault/ontology.yaml`](vault/ontology.yaml) |
| **`relate clone` Single-File `.rl`** | Compiles `vault/` into portable Parquet-backed `data/opsvault.rl` (`373 KB`) | [`data/opsvault.rl`](data/opsvault.rl) |
| **Pre-Filtered `VECTOR INDEX ... WHERE`** | Excludes `DRIFTED` runbooks *inside* the ANN scan (`WHERE r.drift_status = 'VERIFIED'`) | [`src/opsvault/triage.py`](src/opsvault/triage.py) |
| **`FULLTEXT INDEX` + Hybrid `SEARCH`** | Intersects keyword recall over runbook titles/bodies with bit-exact 64-D FNV-1a vectors | [`src/opsvault/embeddings.py`](src/opsvault/embeddings.py) |
| **Cypher 25 Quantified Paths (`->*`)** | Collapses multi-hop downstream alert storms & OTLP traces onto culprit commits | [`src/opsvault/triage.py`](src/opsvault/triage.py), [`src/opsvault/ingestors.py`](src/opsvault/ingestors.py) |
| **Planner Gate (`conn.classify()`, `ADR-0773`)** | Blocks writes (`query_type != 'r'`) including `PROFILE CREATE` before execution | [`src/opsvault/db.py`](src/opsvault/db.py) |
| **Explicit Transactions (`ADR-0775`)** | Rehearses edge rewiring and counterfactual pre-deploy changes (`rollback()`), emits `.md` diffs, and commits with `relate:<n>` bookmarks | [`src/opsvault/healer.py`](src/opsvault/healer.py), [`src/opsvault/preflight.py`](src/opsvault/preflight.py) |
| **Browser WASM + `PROFILE` Plans + `serve`** | Client-side 7-tab War Room (`@relate/relate-wasm@1.6.0`), BYO Stack compiler, `relate.plan/v1` tree, Bolt/HTTP/MCP server | [`web/src/lib/relateEngine.ts`](web/src/lib/relateEngine.ts), [`web/src/lib/byoCompiler.ts`](web/src/lib/byoCompiler.ts) |

---

## Evaluation & benchmark

Reproduced offline against `data/opsvault.rl` across **120 held-out outage cases** (`30` alert storms, `30` drifted-runbook traps, `30` stacktrace/trace cases, `30` adversarial ambiguous cases) — see [`docs/EVIDENCE.md`](docs/EVIDENCE.md):

| Strategy | Root-Cause Service Accuracy | Verified Runbook Precision@1 | Drifted Runbook Poison Rate | Median Latency | p95 Latency |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Flat Vector RAG (Unfiltered)** | 72.5% | 50.0% | 33.3% | 0.72 ms | 1.45 ms |
| **Lexical Full-Text (Unfiltered)** | 75.0% | 54.2% | 35.8% | 0.35 ms | 0.69 ms |
| **OpsVault (Relate 1.6 Hybrid + Graph)** | **95.0%** | **93.3%** | **0.0%** | **1.23 ms** | **6.90 ms** |

---

## Setup and run

OpsVault runs **100% locally with zero Docker and zero API keys**. (Optional: copy `.env.example` to `.env` and set `GEMINI_API_KEY` or `OPENAI_API_KEY` if you want LLM-authored postmortem summaries; when unset, deterministic templates are used.)

### Prerequisites

- Python `3.11+` (`uv` recommended)
- [Relate CLI `v1.6.0`](https://relatedb.ai/docs/get-started/install/) (`curl -sSfL https://relatedb.ai/install.sh | bash`)
- Node.js `20+` (for the browser WASM War Room)

### 1. Install & run CLI, ingestors, healer, & verification (zero API keys)

```bash
git clone https://github.com/Sreejesh06/opsvault.git
cd opsvault

uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -e ".[dev]"

# Triage a 7-service cascading alert storm and quarantine drifted runbooks
.venv/bin/opsvault triage --storm storm-01

# Ingest real Sentry stacktraces, Alertmanager webhooks, PagerDuty v2, or OTLP JSON
.venv/bin/opsvault ingest examples/payloads/sentry_pg_pool_exception.json

# Audit direct and multi-hop transitive runbook drift (CI gate mode: --ci)
.venv/bin/opsvault audit-drift

# Simulate a deploy/env rename in an uncommitted Relate transaction (preflight + Historical Deja-Vu + rollback)
.venv/bin/opsvault preflight --service jwks-rotator --rename-var AUTH_KEYSET_REFRESH_SEC=OIDC_RING_TTL_MS --summary "Rename JWKS TTL"

# Rehearse self-healing a drifted runbook (emits unified Markdown diff + rollback)
.venv/bin/opsvault heal --runbook rb-pgbouncer-pool-saturation-legacy

# Test Relate's planner read-only safety gate (blocked before execution)
.venv/bin/opsvault query "MATCH (n) DETACH DELETE n"

# Scan any real local Git + Docker Compose + Kubernetes repo into a .rl store
.venv/bin/opsvault scan . -o /tmp/self-scan.rl --json

# Run full verification (pytest + 120-case benchmark + Markdown-Vault check + WASM Vitest + Vite build)
make verify
```

### 2. Query both stores directly with `relate` CLI

```bash
# Query the git-tracked Markdown Vault directly in read-only mode (ADR-0807)
relate -d ./vault --read-only --json "MATCH (r:Runbook {drift_status: 'DRIFTED'})-[:GUARDS]->(s:Service) RETURN r.name, s.name"

# Query the compiled single-file .rl store with SEARCH
relate --json -d ./data/opsvault.rl "MATCH (r:Runbook) SEARCH r IN (FULLTEXT INDEX runbook_fts FOR 'pg_stat_activity' LIMIT 3) SCORE AS s RETURN r.name, r.drift_status, s"
```

### 3. Launch the browser WASM War Room (`@relate/relate-wasm@1.6.0`)

```bash
cd web
npm install
npm test
npm run dev
```

### 4. Run the 9-tool MCP server (`opsvault-mcp`) or Bolt/HTTP server (`opsvault serve`)

Point Claude Code, Cursor, Codex, or Gemini CLI at `.venv/bin/opsvault-mcp` (stdio transport) and install [`.agents/skills/opsvault/SKILL.md`](.agents/skills/opsvault/SKILL.md), or run `.venv/bin/opsvault serve` to expose Bolt (`7687`), HTTP (`7474`), and streamable HTTP MCP (`7475`).

---

## Where the data lives

- **Markdown Vault (Directory Mode):** [`vault/`](vault/) (`Service/`, `Runbook/`, `Commit/`, `CodePath/`, `ConfigVar/`, `Incident/`, `Alert/` + [`vault/ontology.yaml`](vault/ontology.yaml))
- **Compiled Single-File Store:** [`data/opsvault.rl`](data/opsvault.rl) (`373 KB` Parquet/WAL bundle with `runbook_embed`, `incident_embed`, and `runbook_fts` indexes)
- **Sample Telemetry Payloads:** [`examples/payloads/`](examples/payloads/)
- **Benchmark Cases & Evidence:** [`data/benchmark_cases.json`](data/benchmark_cases.json) & [`docs/EVIDENCE.md`](docs/EVIDENCE.md)
- **Browser WASM Seed:** [`web/public/opsvault-seed.json`](web/public/opsvault-seed.json)

---

## Prior work disclosure

Parts of the regex-based secret scrubbing (`src/opsvault/scrubber.py`) and Markdown file/env-var reference extraction (`src/opsvault/scanner.py`) adapt patterns from my earlier MIT-licensed project [`Sreejesh06/contextOps`](https://github.com/Sreejesh06/contextOps). all Relate database integration, `vault/ontology.yaml` Markdown-Vault schema, `data/opsvault.rl` dataset, pre-filtered `VECTOR INDEX` + Cypher 25 storm collapse engine, `conn.classify()` gate, transactional self-healing & preflight simulator, real payload ingestors, 9-tool MCP server, 120-case benchmark, and `@relate/relate-wasm` UI were built fresh during the contest period. See [`docs/DISCLOSURE.md`](docs/DISCLOSURE.md).
