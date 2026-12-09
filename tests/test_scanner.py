"""Tests for scanning real local Git + Compose + Markdown repositories into Relate."""

from __future__ import annotations

import subprocess
from pathlib import Path

from opsvault.db import OpsGraphDB
from opsvault.scanner import scan_repository


def test_scans_git_repo_and_detects_missing_path_and_env_var(tmp_path: Path) -> None:
    repo = tmp_path / "sample-service"
    (repo / "src").mkdir(parents=True)
    (repo / "runbooks").mkdir(parents=True)
    (repo / "src" / "main.py").write_text("print('ok')\n", encoding="utf-8")
    (repo / ".env.example").write_text("ACTIVE_POOL_MAX=20\n", encoding="utf-8")
    (repo / "docker-compose.yml").write_text(
        "services:\n  api:\n    depends_on:\n      - postgres\n  postgres:\n    image: postgres:16\n",
        encoding="utf-8",
    )
    (repo / "runbooks" / "api_pool.md").write_text(
        "# API Pool Runbook\n\nCheck `LEGACY_POOL_CAP` in `src/deleted_pool.py`.\n",
        encoding="utf-8",
    )

    subprocess.run(["git", "-C", str(repo), "init"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(repo), "config", "user.email", "test@example.com"], check=True)
    subprocess.run(["git", "-C", str(repo), "config", "user.name", "Test"], check=True)
    subprocess.run(["git", "-C", str(repo), "add", "."], check=True)
    subprocess.run(["git", "-C", str(repo), "commit", "-m", "initial"], check=True, capture_output=True)

    out_rl = tmp_path / "scanned.rl"
    summary = scan_repository(repo, out_rl)

    assert out_rl.is_file()
    assert summary["drift_summary"]["total_runbooks"] == 1
    assert summary["drift_summary"]["drifted_runbook_count"] == 1

    with OpsGraphDB(out_rl, read_only=True) as db:
        deps = db.query_readonly("MATCH (a:Service {name: 'api'})-[:DEPENDS_ON]->(b:Service) RETURN b.name AS dep")
        assert deps.rows[0]["dep"] == "postgres"


def test_scans_kubernetes_deployments_and_configmaps(tmp_path: Path) -> None:
    repo = tmp_path / "k8s-app"
    (repo / "deploy").mkdir(parents=True)
    (repo / "runbooks").mkdir(parents=True)
    (repo / "deploy" / "manifests.yaml").write_text(
        """
apiVersion: v1
kind: ConfigMap
metadata:
  name: checkout-cfg
data:
  PG_MAX_POOL_SIZE: "40"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout-api
spec:
  template:
    spec:
      containers:
        - name: api
          env:
            - name: PAYMENT_URL
              value: "http://payment-svc:8080"
""".strip(),
        encoding="utf-8",
    )
    (repo / "runbooks" / "checkout.md").write_text(
        "# Checkout\n\nCheck `PG_MAX_POOL_SIZE`.\n",
        encoding="utf-8",
    )
    out_rl = tmp_path / "k8s.rl"
    summary = scan_repository(repo, out_rl)
    assert summary["drift_summary"]["drifted_runbook_count"] == 0
    with OpsGraphDB(out_rl, read_only=True) as db:
        deps = db.query_readonly(
            "MATCH (a:Service {name: 'checkout-api'})-[:DEPENDS_ON]->(b:Service) RETURN b.name AS dep"
        )
        assert deps.rows[0]["dep"] == "payment-svc"


def test_scanner_preserves_full_file_extensions_without_truncation(tmp_path: Path) -> None:
    repo = tmp_path / "web-repo"
    (repo / "src" / "ui").mkdir(parents=True)
    (repo / "config").mkdir(parents=True)
    (repo / "deploy").mkdir(parents=True)
    (repo / "runbooks").mkdir(parents=True)

    expected_paths = {
        "src/ui/CheckoutButton.tsx",
        "src/ui/LegacyBanner.jsx",
        "config/routes.json",
        "deploy/ingress.yaml",
    }
    for rel in expected_paths:
        (repo / rel).write_text("// stub\n", encoding="utf-8")

    (repo / "runbooks" / "frontend_deploy.md").write_text(
        "# Frontend Deploy\n\n"
        "Inspect `src/ui/CheckoutButton.tsx`, `src/ui/LegacyBanner.jsx`, "
        "`config/routes.json`, and `deploy/ingress.yaml`.\n",
        encoding="utf-8",
    )

    out_rl = tmp_path / "ext.rl"
    summary = scan_repository(repo, out_rl)
    assert summary["drift_summary"]["drifted_runbook_count"] == 0

    with OpsGraphDB(out_rl, read_only=True) as db:
        rows = db.query_readonly(
            "MATCH (:Runbook)-[:REFERENCES_PATH]->(p:CodePath) RETURN p.path AS path"
        ).rows
        scanned_paths = {str(r["path"]) for r in rows}

    assert scanned_paths == expected_paths
