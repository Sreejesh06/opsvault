"""Tests for transactional runbook self-healing and bidirectional Markdown-Vault sync."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

from opsvault.db import OpsGraphDB
from opsvault.healer import heal_runbook, record_postmortem


def test_heal_dry_run_rolls_back_and_apply_syncs_markdown_vault(tmp_path: Path) -> None:
    copy_rl = tmp_path / "opsvault.rl"
    shutil.copy2("data/opsvault.rl", copy_rl)
    vault_copy = tmp_path / "vault"
    shutil.copytree("vault", vault_copy)

    rb_name = "rb-pgbouncer-pool-saturation-legacy"
    with OpsGraphDB(copy_rl) as db:
        dry = heal_runbook(db, rb_name, vault_dir=vault_copy, apply=False)
        assert dry["rolled_back"] is True
        assert dry["before"][0]["broken_refs"] == 2
        assert dry["during_transaction"][0]["broken_refs"] == 0
        assert dry["after_rollback"][0]["broken_refs"] == 2
        assert "- '[[ConfigVar/DB_POOL_MAX]]'" in dry["diff"]
        assert "+ - '[[ConfigVar/PG_MAX_POOL_SIZE]]'" in dry["diff"] or "+- '[[ConfigVar/PG_MAX_POOL_SIZE]]'" in dry["diff"]

        applied = heal_runbook(db, rb_name, vault_dir=vault_copy, apply=True)
        assert applied["applied"] is True
        assert applied["vault_synced"] is True
        assert applied["bookmark"].startswith("relate:")
        assert applied["verified"][0]["broken_refs"] == 0

        pm = record_postmortem(
            db,
            incident_id="inc-heal-901",
            root_service="pgbouncer-primary",
            commit_sha="c112a90",
            summary="Resolved after healing runbook.",
            runbook_name=rb_name,
            vault_dir=vault_copy,
        )
        assert pm["vault_file"] is not None
        assert Path(pm["vault_file"]).is_file()

    # Verify the updated Markdown vault opens cleanly via `relate --read-only`
    relate_bin = shutil.which("relate") or str(Path.home() / ".local" / "bin" / "relate")
    if Path(relate_bin).exists():
        proc = subprocess.run(
            [
                relate_bin,
                "-d",
                str(vault_copy),
                "--read-only",
                "--json",
                f"MATCH (r:Runbook {{name: '{rb_name}'}}) RETURN r.drift_status AS status",
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        assert "VERIFIED" in proc.stdout
