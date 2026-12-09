# opsvault (Relate 1.6.0 Command Extension)

Read-only native Relate `command` extension (`protocol: "2025-06-18"`, Python 3 stdlib only).
Calls only `read_cypher` and `report_output` (never `write_cypher`).

## Quickstart

```bash
# 1. Verify the extension manifest, executable, MCP handshake, and tool table
relate extension check ./extensions/opsvault

# 2. Install locally into $XDG_CONFIG_HOME/relate/extensions/opsvault
relate extension install opsvault --from ./extensions/opsvault

# 3. Collapse an alert storm using Cypher 25 quantified paths (- [:DEPENDS_ON]->*)
relate run opsvault -d ./data/opsvault.rl --storm storm-01

# 4. Run direct + multi-hop runbook drift audit or store inventory
relate run opsvault -d ./data/opsvault.rl --mode audit
relate run opsvault -d ./data/opsvault.rl --mode stats

# Raw Markdown vault inspection (zero sidecar files)
relate -d ./vault --read-only --json "MATCH (r:Runbook) RETURN r.drift_status AS status, count(*) AS cnt"
```

## Flags

- `--mode`: `triage` (default), `audit`, or `stats`
- `--storm`: alert storm window ID for `triage` mode (default `storm-01`)
