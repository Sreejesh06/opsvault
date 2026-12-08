# Prior Work & Contest Disclosure

Per the **Relate by Neo4j Hackathon Official Rules (Section 3)** and organizer clarification on Devpost, this document clearly distinguishes prior open-source work from code written specifically during the contest period (`Nov 11 – Dec 11, 2026`).

## Before vs. During Contest Breakdown

| Component | Origin & Dates | Details |
| :--- | :--- | :--- |
| **Prior Project Concept & Regex Patterns** (`Sreejesh06/contextOps`) | Pre-contest (`Jul – Nov 2026`, MIT License, same sole author) | `contextOps` explored incident triage over PostgreSQL (`pgvector`) + Redis + Docker Compose. Two regex utility ideas — credential/DSN scrubbing patterns (`src/opsvault/scrubber.py`) and Markdown file/env-var reference regexes (`src/opsvault/scanner.py`) — were adapted and refactored from `contextOps` (`pii_scrubber.py` and `drift_analyzer.py`). |
| **All Relate Graph Engine & Schema** (`src/opsvault/db.py`, `triage.py`, `drift.py`, `embeddings.py`) | Built during contest (`Dec 2026`) | 100% new codebase built on `relate-db==1.6.0` (`conn.classify()` planner safety gate, explicit `begin`/`commit`/`rollback` rehearsal, Cypher 25 `->*` alert-storm causal collapse, pre-filtered `VECTOR INDEX ... WHERE r.drift_status = 'VERIFIED'`, `FULLTEXT INDEX`). |
| **Markdown Vault & Compiled Store** (`vault/`, `vault/ontology.yaml`, `data/opsvault.rl`) | Built during contest (`Dec 2026`) | Fresh 36-service, 72-runbook, 120-commit, 40-incident, 10-storm Markdown Vault conforming to `ontology-graph-spec/1.1.0` (`ADR-0649` / `ADR-0807`) and transcoded via `relate clone`. |
| **CLI, 6-Tool MCP Server, & Agent Skill** (`cli.py`, `mcp_server.py`, `.agents/skills/opsvault/`) | Built during contest (`Dec 2026`) | New `opsvault` CLI, `opsvault-mcp` stdio MCP server, and local Git repository -> `.rl` scanner. |
| **40-Case Benchmark & Evidence** (`scripts/benchmark.py`, `docs/EVIDENCE.md`) | Built during contest (`Dec 2026`) | Deterministic offline A/B harness comparing Flat Vector RAG vs. Lexical FTS vs. OpsVault. |
| **Browser WASM SRE War Room** (`web/`) | Built during contest (`Dec 2026`) | New React 19 + `@relate/relate-wasm@1.6.0` static app running Cypher 25, `VECTOR INDEX`, `db.classify()`, and `db.begin()`/`rollback()`/`commit()` entirely client-side. |
