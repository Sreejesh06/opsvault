# OpsVault Architecture

## 1. System & Storage Flow

```mermaid
flowchart LR
    subgraph Sources["Operational & Repo Sources"]
        REPO["Local Git Repo\n(Compose + K8s + .env + Docs)"]
        TELEM["Telemetry Payloads\n(Sentry · Alertmanager · PagerDuty · OTLP)"]
        VAULT["vault/*.md + ontology.yaml\n(ADR-0649 / ADR-0807)"]
    end

    subgraph Engine["Relate 1.6.0 Embedded Engine"]
        SCRUB["Pre-WAL Secret Scrubber"]
        CLONE["relate clone --to-snapshot-format parquet"]
        RL[("data/opsvault.rl\n(VECTOR + FULLTEXT + RANGE)")]
        GATE["Planner Gate\nconn.classify() (ADR-0773)"]
        TX["Explicit Tx Rehearsal\nbegin / rollback / commit (ADR-0775)"]
    end

    subgraph Surfaces["Interfaces"]
        CLI["opsvault CLI\ntriage · audit-drift · preflight · ingest · heal · scan · serve"]
        MCP["opsvault-mcp\n9 Typed MCP Tools"]
        WASM["web/ Browser War Room\n7-Tab @relate/relate-wasm@1.6.0 + BYO Compiler"]
    end

    VAULT -->|read-only directly| CLI
    VAULT --> CLONE --> RL
    REPO -->|opsvault scan| RL
    TELEM --> SCRUB --> RL
    RL --> GATE --> CLI & MCP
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

## 3. Core Engineering Decisions

1. **Bit-Exact Cross-Language 64-D Embeddings ([`embeddings.py`](../src/opsvault/embeddings.py), [`embeddings.ts`](../web/src/lib/embeddings.ts)):**
   - Dimensions `0..23` encode 24 orthogonal operational subsystem axes (`pgbouncer`, `valkey/redis`, `jwks/oidc`, `kafka`, `envoy`, `oomkilled`, `outbox/cdc`, etc.) scaled by `2.2 * ln(1 + hits)`.
   - Dimensions `24..63` hash unigrams and adjacent bigrams using unsigned 32-bit **FNV-1a** (`0x811C9DC5`, `0x01000193`), L2-normalized and rounded to `1e-6`. Python and browser WASM produce identical vectors (`max_diff = 0.0`) with zero external API keys.
2. **Pre-Filtered ANN Index Quarantine ([`triage.py`](../src/opsvault/triage.py)):**
   - `CREATE VECTOR INDEX runbook_embed ... WITH [r.drift_status, r.severity]` allows `SEARCH r IN (VECTOR INDEX runbook_embed FOR vector($vec, 64, FLOAT32) WHERE r.drift_status = 'VERIFIED' LIMIT 12)` to filter out drifted runbooks *inside* the index scan so stale docs never displace valid ones.
3. **Planner-Time Access Boundary ([`db.py`](../src/opsvault/db.py)):**
   - Every read-only CLI, MCP, and browser query passes through `conn.classify()` before execution, rejecting `CREATE`, `SET`, `MERGE`, `DETACH DELETE`, and disguised `PROFILE CREATE` queries (`query_type != 'r'`).
4. **Counterfactual Pre-Deploy Simulation ([`preflight.py`](../src/opsvault/preflight.py)) & BYO Stack WASM Compiler ([`byoCompiler.ts`](../web/src/lib/byoCompiler.ts)):**
   - `opsvault preflight` and the browser **Pre-Deploy Simulator** inject synthetic deploy commits inside `db.begin()`, audit direct + multi-hop downstream runbook drift, query `VECTOR INDEX incident_embed` for historical outage Deja-Vu, and guarantee `rollback()`.
   - `compileCustomStackInWasm` compiles pasted `docker-compose.yml`, redacted `.env` keys, and Markdown runbooks into an isolated browser `RelateDb(false)` instance.
