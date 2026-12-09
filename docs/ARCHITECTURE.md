# OpsVault Architecture

## 1. System & Storage Flow

```mermaid
flowchart LR
    subgraph Sources["Operational & Repo Sources"]
        REPO["Local Git Repo\n(Compose + K8s + .env + Docs)"]
        TELEM["Telemetry Payloads\n(Sentry · Alertmanager · PagerDuty · OTLP)"]
        VAULT["vault/*.md + ontology.yaml\n(ADR-0649 / ADR-0807)"]
    end

    subgraph Engine["Relate 1.6.0 Embedded Engine (< 1 MiB RAM)"]
        SCRUB["Pre-WAL Secret Scrubber"]
        CLONE["relate clone --to-snapshot-format parquet\n+ CALL db.ontology.set($yaml)"]
        RL[("data/opsvault.rl (364 KiB)\nVECTOR + FULLTEXT + RANGE\nEmbedded opsvault-sre-graph")]
        GATE["Planner Gate\nconn.classify() (ADR-0773)"]
        TX["Explicit Tx Rehearsal\nbegin / rollback / commit (ADR-0775)"]
    end

    subgraph Surfaces["5 Synchronized Interfaces"]
        CLI["opsvault CLI (10 commands)\nstats · triage · audit-drift · preflight (--patch/--git-diff/--ci) · ingest · heal · rehearse · scan · query · serve"]
        EXT["Native Relate Extension\nextensions/opsvault/ (relate run opsvault)"]
        MCP["opsvault-mcp\n9 Typed MCP Tools"]
        WASM["web/ Incident Triage Studio\nLanding + 5 Workspaces (@relate/relate-wasm@1.6.0)"]
    end

    VAULT -->|read-only directly| CLI
    VAULT --> CLONE --> RL
    REPO -->|opsvault scan| RL
    TELEM --> SCRUB --> RL
    RL --> GATE --> CLI & EXT & MCP
    RL --> TX --> CLI & MCP
    TX -->|bidirectional sync| VAULT
    RL -->|opsvault-seed.json| WASM
```

## 2. Property Graph Schema (`vault/ontology.yaml`)

```mermaid
flowchart TD
    A["Alert"] -->|FIRED_ON| S["Service"]
    S -->|DEPENDS_ON| S
    C["Commit"] -->|DEPLOYED_TO| S
    C -->|TOUCHED_PATH| P["CodePath"]
    C -->|CHANGED_VAR| V["ConfigVar"]
    R["Runbook"] -->|GUARDS| S
    R -->|REFERENCES_PATH| P
    R -->|REFERENCES_VAR| V
    I["Incident"] -->|CAUSED_BY| C
    I -->|IMPACTED_SERVICE| S
    I -->|RESOLVED_WITH| R
```

Across [`vault/ontology.yaml`](../vault/ontology.yaml), [`data/opsvault.rl`](../data/opsvault.rl) (`372,736 bytes` / `364 KiB`), and [`web/public/opsvault-seed.json`](../web/public/opsvault-seed.json) (`388,773 bytes`), the seeded Northstar Commerce graph contains **422 nodes** across **7 labels** (`Commit`: 120, `Runbook`: 72, `CodePath`: 52, `ConfigVar`: 52, `Alert`: 50 across 10 storm windows, `Incident`: 40, `Service`: 36) and **651 edges** across **11 relationship types**, indexed by 2 `VECTOR` indexes (`runbook_embed`, `incident_embed`), 1 `FULLTEXT` index (`runbook_fts`), 9 `RANGE` indexes, and 2 lookup indexes. [`scripts/build_store.py`](../scripts/build_store.py) embeds `vault/ontology.yaml` directly into `data/opsvault.rl` via `CALL db.ontology.set($yaml)` (`preview='ontology'`, queried via `CALL db.ontology.get('json')` as `opsvault-sre-graph`), and `opsvault stats` reports live in-process memory (`memory_usage_bytes: 899,461`).

## 3. Core Engineering Decisions

1. **Bit-Exact Cross-Language 64-D Embeddings ([`embeddings.py`](../src/opsvault/embeddings.py), [`embeddings.ts`](../web/src/lib/embeddings.ts)):**
   - Dimensions `0..23` encode 24 orthogonal operational subsystem axes (`pgbouncer`, `valkey/redis`, `jwks/oidc`, `kafka`, `envoy`, `oomkilled`, `outbox/cdc`, etc.) scaled by `2.2 * ln(1 + hits)`.
   - Dimensions `24..63` hash unigrams and adjacent bigrams using unsigned 32-bit **FNV-1a** (`0x811C9DC5`, `0x01000193`), L2-normalized and rounded to `1e-6`. Python and browser WASM produce identical vectors (`max_diff = 0.0`) with zero external API keys.
2. **Pre-Filtered ANN Index Quarantine ([`triage.py`](../src/opsvault/triage.py)):**
   - `CREATE VECTOR INDEX runbook_embed ... WITH [r.drift_status, r.severity]` allows `SEARCH r IN (VECTOR INDEX runbook_embed FOR vector($vec, 64, FLOAT32) WHERE r.drift_status = 'VERIFIED' LIMIT 12)` to exclude drifted runbooks *inside* the index scan so stale docs never displace valid ones.
3. **Planner-Time Access Boundary ([`db.py`](../src/opsvault/db.py)):**
   - Every read-only CLI, MCP, and browser query passes through `conn.classify()` (or WASM `db.classify()`) before execution, rejecting `CREATE`, `SET`, `MERGE`, `DETACH DELETE`, and disguised `PROFILE CREATE` queries (`query_type != 'r'`).
4. **Counterfactual Pre-Deploy Unified-Diff Gate ([`preflight.py`](../src/opsvault/preflight.py)) & Self-Healing Markdown Sync ([`healer.py`](../src/opsvault/healer.py)):**
   - `parse_unified_diff_for_preflight` parses unified `.patch` / `git diff` hunks (`--- a/...`, `+++ b/...`, `deleted file mode`, `rename from`/`rename to`, `-OLD_VAR=...`/`+NEW_VAR=...` — see [`examples/patches/`](../examples/patches/)) and automatically resolves the owning `Service` from the Relate graph (`Runbook-[:GUARDS]->Service`, `Commit-[:DEPLOYED_TO]->Service`, or path match) when no `--service` flag is given.
   - `opsvault preflight` (`--patch`, `--git-diff`, `--ci` GitHub Actions annotations) and the browser **`Deploy Checks`** workspace ([`PreflightSimulatorView.tsx`](../web/src/components/PreflightSimulatorView.tsx)) inject synthetic deploy commits inside `db.begin()`, audit direct + multi-hop downstream runbook drift, query `VECTOR INDEX incident_embed` for historical outage similarity, and guarantee `rollback()`.
   - `opsvault heal` and the browser **`Runbooks`** workspace ([`RunbooksWorkspace.tsx`](../web/src/components/RunbooksWorkspace.tsx)) rehearse `REFERENCES_VAR` / `REFERENCES_PATH` rewiring inside an open transaction, preview a unified Markdown diff, and commit with `relate:<n>` bookmarks.
5. **Native Relate 1.6.0 Command Extension ([`extensions/opsvault/`](../extensions/opsvault/README.md)):**
   - `opsvault_ext.py` implements Relate's `protocol: "2025-06-18"` MCP stdio command extension contract in 100% Python 3 stdlib, calling strictly `read_cypher` and `report_output` (never `write_cypher`) for `relate run opsvault -d ./data/opsvault.rl` across `--mode triage` (Cypher 25 `->*` collapse + `VERIFIED`/`DRIFTED` runbooks), `--mode audit`, and `--mode stats` with interactive `starters`.
6. **5-Workspace WASM Incident Triage Studio & BYO Stack Compiler ([`App.tsx`](../web/src/App.tsx), [`relateEngine.ts`](../web/src/lib/relateEngine.ts), [`byoCompiler.ts`](../web/src/lib/byoCompiler.ts)):**
   - **Landing Page ([`LandingPageView.tsx`](../web/src/components/LandingPageView.tsx)) + 5 Workspaces:**
     1. **`Incidents`** ([`IncidentsWorkspace.tsx`](../web/src/components/IncidentsWorkspace.tsx)): prioritized queue, interactive [`TopologyGraph.tsx`](../web/src/components/TopologyGraph.tsx), [`OutageReplayBar.tsx`](../web/src/components/OutageReplayBar.tsx) cascade timeline, [`ServiceInspector.tsx`](../web/src/components/ServiceInspector.tsx), and 3-step resolution playbook.
     2. **`Deploy Checks`** ([`PreflightSimulatorView.tsx`](../web/src/components/PreflightSimulatorView.tsx)): dry-run PR queue (`PR #1842`, `PR #1845`, `PR #1849`, `PR #1851`, `+ Custom check`) with transactional rollback.
     3. **`Runbooks`** ([`RunbooksWorkspace.tsx`](../web/src/components/RunbooksWorkspace.tsx)): filterable library (`Outdated` / `Verified` / `All`), inline transaction diff repair (`Preview & apply fix`, `Apply update`, `Cancel`), batch repair (`Fix all outdated`), and new runbook composer.
     4. **`Service Map`** ([`ServiceMapWorkspace.tsx`](../web/src/components/ServiceMapWorkspace.tsx)): `Service coverage` cards and `Full dependency mesh` graph with gap detection.
     5. **`Query Console`** ([`App.tsx`](../web/src/App.tsx), [`PlanTreeView.tsx`](../web/src/components/PlanTreeView.tsx)): Cypher 25 editor with 5 preset queries, `Read-only safety gate (blocks writes)`, and `PROFILE` (`relate.plan/v1`) plan tree.
   - **4 Shared Modals:** [`ReportAlertModal.tsx`](../web/src/components/ReportAlertModal.tsx) (Sentry/Alertmanager/PagerDuty/OTLP secret scrubbing & ingestion), [`ConnectStackModal.tsx`](../web/src/components/ConnectStackModal.tsx) (`buildSeedFromCustomStack` / `compileCustomStackInWasm` for pasted `docker-compose.yml`, `.env`, and Markdown runbooks inside an isolated `RelateDb`), [`CommandPaletteModal.tsx`](../web/src/components/CommandPaletteModal.tsx) (`⌘K`), and [`AboutOverviewModal.tsx`](../web/src/components/AboutOverviewModal.tsx).
