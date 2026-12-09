# Judge Evaluation Guide — OpsVault

This guide maps **OpsVault** 1-to-1 against all **five Relate by Neo4j Hackathon judging criteria (`100 points total`)**, linking every claim to exact source files, Relate `1.6.0` primitives, and commands a judge can verify in under three minutes with zero API keys and zero Docker.

---

## 3-Minute Verification Walkthrough

| Time | Command / Surface | What You Will Verify |
| :--- | :--- | :--- |
| **0:00 – 0:45** | Open the live browser WASM War Room ([`opsvault-olive.vercel.app`](https://opsvault-olive.vercel.app) or `cd web && npm run dev`) | Boots `@relate/relate-wasm@1.6.0` client-side in ~150 ms. Replay the **03:14 AM Flight Recorder** wave and inspect the **On-Call Sleep Ledger** KPI card; switch to **Pre-Deploy Simulator** for transactional blast-radius + `incident_embed` Deja-Vu (`rolled_back=true`), or **BYO Stack → Graph** to compile a custom `docker-compose.yml` + `.env` + Markdown runbook locally in WASM. |
| **0:45 – 1:30** | Test **Live Payload Ingest**, **Tx Rehearsal (ADR-0775)** & **Cypher & PROFILE (ADR-0773)** in the browser | Ingest a Sentry stacktrace + leaked Postgres DSN onto commit `c8f41a2`; click **Begin Transaction & Rewire Graph** (`db.begin()` -> broken edges drop `2 -> 0` -> inspect unified Markdown diff -> `db.rollback()` restores `2`); run `PROFILE Execution Plan` (`relate.plan/v1`) and **Test Planner Safety Gate** (`db.classify()` blocks `DETACH DELETE`). |
| **1:30 – 3:00** | Run `make verify` (or `.venv/bin/pytest -v`, `scripts/benchmark.py`, `relate -d ./vault --read-only ...`) | Confirms `vault/` opens directly as an unbootstrapped Markdown Vault (`ADR-0807`), `data/opsvault.rl` reproduces **95.0%** root-cause accuracy / **93.3%** verified runbook P@1 / **0.0%** drifted poison rate across **120 cases** in **1.23 ms** median, and all Python + Vitest WASM suites pass. |

---

## Criterion-by-Criterion Rubric Map (100 Points)

### 1. Relate and Connected Context (30 Points)
- **Dual Relate Persistence (`ADR-0649` + `ADR-0807` + `relate clone`):**
  - [`vault/ontology.yaml`](vault/ontology.yaml) declares all 7 node labels, 11 relationship types, `RANGE` indexes, and `FULLTEXT` index under `ontology-graph-spec/1.1.0`.
  - `relate -d ./vault --read-only "MATCH (n) RETURN count(n)"` queries the Markdown files directly with zero `.relate/` lockfiles.
  - `relate clone ./vault ./data/opsvault.rl --to-snapshot-format parquet` packs the vault into a 372 KB single-file store.
- **Pre-Filtered `VECTOR INDEX ... WHERE` + Hybrid `FULLTEXT INDEX` + Cypher 25 `->*`:**
  - [`src/opsvault/triage.py`](src/opsvault/triage.py) collapses downstream alerts with `-[:DEPENDS_ON]->*` and quarantines drifted runbooks *inside* `SEARCH r IN (VECTOR INDEX runbook_embed ... WHERE r.drift_status = 'VERIFIED')`.
- **Planner Gate (`ADR-0773`) & Explicit Transactions (`ADR-0775`):**
  - [`src/opsvault/db.py`](src/opsvault/db.py) enforces `conn.classify()` read-only gating and `begin`/`rollback`/`commit` (`relate:<n>` bookmarks).
- **Zero-Install Browser WASM (`@relate/relate-wasm@1.6.0`) & `serve` Interop:**
  - [`web/src/lib/relateEngine.ts`](web/src/lib/relateEngine.ts) runs bit-exact 64-D embeddings, `VECTOR INDEX`, `PROFILE` (`relate.plan/v1`), `db.classify()`, and `db.begin()`/`rollback()`/`commit()` in-browser; `opsvault serve` exposes Bolt + HTTP + streamable MCP.

### 2. Functionality and Completeness (25 Points)
- **End-to-End CLI (`opsvault`):** `stats`, `triage`, `audit-drift` (`--ci`), `preflight` (counterfactual transaction blast radius + Deja-Vu), `ingest`, `heal` (`--diff` / `--apply`), `scan` (Git + Docker Compose + Kubernetes manifests), `rehearse`, `query`, `serve`.
- **9-Tool MCP Server (`opsvault-mcp`):** [`src/opsvault/mcp_server.py`](src/opsvault/mcp_server.py) (including `preflight_deploy_impact`) + [`.agents/skills/opsvault/SKILL.md`](.agents/skills/opsvault/SKILL.md).
- **Automated Verification:** Python `pytest` suite (`tests/*.py`) + TypeScript `vitest` WASM suite ([`web/src/lib/__tests__/relateWasm.test.ts`](web/src/lib/__tests__/relateWasm.test.ts)) + GitHub Actions CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

### 3. Usefulness (20 Points)
- **Real Telemetry & Infrastructure Formats:** [`src/opsvault/ingestors.py`](src/opsvault/ingestors.py) ingests **Sentry exception stacktraces**, **Prometheus Alertmanager v4 webhooks**, **PagerDuty v2**, and **OpenTelemetry (`OTLP`) traces** (`examples/payloads/*.json`), scrubbing DSNs/JWTs pre-WAL via [`src/opsvault/scrubber.py`](src/opsvault/scrubber.py).
- **Quantified Improvement Over Flat RAG:** [`docs/EVIDENCE.md`](docs/EVIDENCE.md) documents 120 held-out cases across 4 tiers (`93.3%` vs. `50.0%` P@1, `0.0%` vs. `33.3%` drifted poison rate) plus honest failure boundaries.

### 4. Documentation and Reproducibility (15 Points)
- Exact hackathon README sections (`Use case`, `How it uses Relate`, `Setup and run`, `Where the data lives`), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/DISCLOSURE.md`](docs/DISCLOSURE.md), and one-command `make verify`.

### 5. Creativity (10 Points)
- **Self-Healing Markdown Vault:** [`src/opsvault/healer.py`](src/opsvault/healer.py) rehearses edge rewiring inside a Relate transaction, emits a unified `.md` + YAML `[[wikilink]]` diff, and commits bidirectionally to both `.rl` and `vault/Runbook/*.md`.
- **Pre-Deploy Counterfactual Blast Radius + Outage Deja-Vu:** [`src/opsvault/preflight.py`](src/opsvault/preflight.py) and **Preflight Simulator** simulate risky var renames inside an uncommitted Relate transaction, surface `incident_embed` historical twins, and roll back cleanly.
- **Zero-Install BYO Stack WASM Compiler & 03:14 AM Flight Recorder:** [`web/src/lib/byoCompiler.ts`](web/src/lib/byoCompiler.ts) compiles pasted `docker-compose.yml` + `.env` + runbooks straight into a browser `RelateDb`, while [`web/src/components/OutageReplayBar.tsx`](web/src/components/OutageReplayBar.tsx) quantifies collateral on-call teams spared a 3 AM page.
