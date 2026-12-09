"""End-to-end tests for the native Relate 1.6.0 `opsvault` command extension."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

from opsvault.db import OpsGraphDB

ROOT = Path(__file__).resolve().parent.parent
EXT_DIR = ROOT / "extensions" / "opsvault"
MANIFEST_PATH = EXT_DIR / "extension.json"
EXECUTABLE_PATH = EXT_DIR / "opsvault_ext.py"
STORE_PATH = ROOT / "data" / "opsvault.rl"
VAULT_DIR = ROOT / "vault"


def _run_extension_session(
    db_path: Path,
    envelope: dict[str, Any],
) -> tuple[int, list[str], dict[str, Any], str]:
    """Run opsvault_ext.py over MCP 2025-06-18 stdio backed by OpsGraphDB(read_only=True)."""
    proc = subprocess.Popen(
        [sys.executable, str(EXECUTABLE_PATH)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        cwd=ROOT,
    )
    assert proc.stdin is not None and proc.stdout is not None and proc.stderr is not None

    called_tools: list[str] = []
    reported: dict[str, Any] = {}

    with OpsGraphDB(db_path, read_only=True) as db:
        proc.stdin.write(json.dumps(envelope) + "\n")
        proc.stdin.flush()

        while True:
            line = proc.stdout.readline()
            if not line:
                break
            msg = json.loads(line)
            method = msg.get("method")
            req_id = msg.get("id")
            params = msg.get("params") or {}

            if method == "initialize":
                assert params.get("protocolVersion") == "2025-06-18"
                reply = {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "protocolVersion": "2025-06-18",
                        "capabilities": {"tools": {}},
                        "serverInfo": {"name": "test-relate-host", "version": "1.6.0"},
                        "caps": {"max_rows": 10000},
                        "capacity": {"read_only": True},
                    },
                }
                proc.stdin.write(json.dumps(reply) + "\n")
                proc.stdin.flush()
            elif method == "notifications/initialized":
                continue
            elif method == "tools/call":
                tool_name = str(params.get("name", ""))
                args = params.get("arguments") or {}
                called_tools.append(tool_name)
                assert tool_name in {"read_cypher", "report_output"}, f"Unexpected tool call: {tool_name}"

                if tool_name == "read_cypher":
                    res = db.query_readonly(str(args["statement"]), args.get("parameters"))
                    payload = {"rows": res.rows}
                else:
                    reported = dict(args)
                    payload = {"ok": True}

                reply = {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": json.dumps(payload, default=str)}]
                    },
                }
                proc.stdin.write(json.dumps(reply) + "\n")
                proc.stdin.flush()
            else:
                raise AssertionError(f"Unexpected JSON-RPC method: {method}")

    stderr = proc.stderr.read()
    returncode = proc.wait(timeout=10)
    return returncode, called_tools, reported, stderr


def test_extension_manifest_and_executable_permissions() -> None:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    assert manifest["kind"] == "command"
    assert manifest["name"] == "opsvault"
    assert manifest["version"] == "0.1.0"
    assert manifest["protocol"] == "2025-06-18"
    assert manifest["commit"] == "per-batch"
    assert manifest["executable"] == "opsvault_ext.py"
    assert manifest["flags"] == [
        {"kind": "string", "name": "mode", "default": "triage"},
        {"kind": "string", "name": "storm", "default": "storm-01"},
    ]
    assert EXECUTABLE_PATH.exists()
    assert os.access(EXECUTABLE_PATH, os.X_OK)


def test_extension_triage_mode_over_mcp_stdio() -> None:
    rc, tools, reported, stderr = _run_extension_session(
        STORE_PATH,
        {"mode": "triage", "storm": "storm-01"},
    )
    assert rc == 0, stderr
    assert "write_cypher" not in tools
    assert tools[-1] == "report_output"
    assert set(tools) == {"read_cypher", "report_output"}

    text = reported["text"]
    assert "pgbouncer-primary" in text
    assert "c112a90" in text
    assert "rb-pgbouncer-pool-saturation-v2" in text
    assert "rb-pgbouncer-pool-saturation-legacy" in text
    assert "coverage=100%" in text
    assert len(reported["starters"]) >= 2


def test_extension_audit_mode_over_mcp_stdio() -> None:
    rc, tools, reported, stderr = _run_extension_session(
        STORE_PATH,
        {"mode": "audit", "storm": "storm-01"},
    )
    assert rc == 0, stderr
    assert "write_cypher" not in tools
    assert tools[-1] == "report_output"

    text = reported["text"]
    assert "16/72 drifted runbook(s)" in text
    assert "79 finding(s)" in text
    assert "BROKEN_CODE_PATH" in text
    assert len(reported["starters"]) >= 2


def test_extension_stats_mode_over_mcp_stdio() -> None:
    rc, tools, reported, stderr = _run_extension_session(
        STORE_PATH,
        {"mode": "stats", "storm": "storm-01"},
    )
    assert rc == 0, stderr
    assert "write_cypher" not in tools
    assert tools[-1] == "report_output"

    text = reported["text"]
    assert "422 nodes, 651 relationships" in text
    assert "VERIFIED=56" in text
    assert "DRIFTED=16" in text
    assert "runbook_embed(VECTOR)" in text
    assert len(reported["starters"]) >= 2


def test_extension_mounts_against_readonly_vault_with_zero_sidecars() -> None:
    rc, tools, reported, stderr = _run_extension_session(
        VAULT_DIR,
        {"mode": "audit", "storm": "storm-01"},
    )
    assert rc == 0, stderr
    assert "write_cypher" not in tools
    assert "16/72 drifted runbook(s)" in reported["text"]
    sidecars = [p for p in VAULT_DIR.rglob("*") if p.name.startswith(".relate")]
    assert sidecars == []


def test_extension_rejects_unknown_mode() -> None:
    rc, _tools, _reported, stderr = _run_extension_session(
        STORE_PATH,
        {"mode": "invalid-mode", "storm": "storm-01"},
    )
    assert rc != 0
    assert "unknown mode" in stderr
