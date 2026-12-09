"""Scan any real local Git repository + Compose/K8s manifests + Markdown runbooks into a Relate .rl store."""

from __future__ import annotations

import os
import re
import subprocess
from pathlib import Path
from typing import Any

import yaml

from opsvault.db import OpsGraphDB
from opsvault.drift import audit_runbook_drift
from opsvault.embeddings import EMBEDDING_DIM, embed_text
from opsvault.scrubber import scrub_text

_PATH_EXTS = (
    "prisma|tsx|ts|json|jsx|mjs|cjs|js|yaml|yml|toml|conf|java|sql|py|go|rs|kt|rb|sh|tf"
)
_FILE_REF_RE = re.compile(
    rf"(?<![A-Za-z0-9_://.-])((?:[A-Za-z0-9_-]+/)+[A-Za-z0-9_.-]+\.(?:{_PATH_EXTS}))(?![A-Za-z0-9_])"
)
_ENV_REF_RE = re.compile(r"\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b")
_ENV_HINT_TOKENS = (
    "DB_", "PG_", "POSTGRES_", "REDIS_", "VALKEY_", "KAFKA_", "API_", "WEBHOOK_",
    "AUTH_", "JWT_", "JWKS_", "OTEL_", "SENTRY_", "GROQ_", "OPENAI_", "GEMINI_",
    "_URL", "_URI", "_DSN", "_MAX", "_MIN", "_TIMEOUT", "_LIMIT", "_PORT", "_HOST",
)
_IGNORED_VARS = frozenset({
    "READ_ONLY", "CAUTIOUS_MUTATION", "DRIFT_DETECTED", "INSUFFICIENT_EVIDENCE",
    "PRIMARY_KEY", "NOT_NULL", "CURRENT_TIMESTAMP",
})


def _slug(value: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]+", "-", value).strip("-") or "node"


_SVC_REF_RE = re.compile(r"https?://([a-z0-9-]+)(?::\d+|\.svc|\b)")


def _parse_compose(repo_path: Path) -> tuple[dict[str, dict[str, Any]], list[tuple[str, str]]]:
    services: dict[str, dict[str, Any]] = {}
    deps: list[tuple[str, str]] = []
    for fname in ("docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"):
        fpath = repo_path / fname
        if not fpath.is_file():
            continue
        try:
            data = yaml.safe_load(fpath.read_text(encoding="utf-8", errors="ignore")) or {}
        except yaml.YAMLError:
            continue
        raw_svcs = data.get("services") or {}
        if not isinstance(raw_svcs, dict):
            continue
        for svc_name, cfg in raw_svcs.items():
            cfg = cfg or {}
            services[str(svc_name)] = {"name": str(svc_name), "tier": "compose-service", "source": fname}
            raw_deps = cfg.get("depends_on") or []
            if isinstance(raw_deps, dict):
                raw_deps = list(raw_deps.keys())
            if isinstance(raw_deps, list):
                for dep in raw_deps:
                    deps.append((str(svc_name), str(dep)))
                    services.setdefault(str(dep), {"name": str(dep), "tier": "compose-service", "source": fname})
    return services, deps


def _parse_kubernetes_manifests(
    repo_path: Path,
) -> tuple[dict[str, dict[str, Any]], list[tuple[str, str]], dict[str, bool]]:
    """Parse Kubernetes Deployment/StatefulSet/DaemonSet/ConfigMap YAML manifests."""
    services: dict[str, dict[str, Any]] = {}
    deps: list[tuple[str, str]] = []
    env_vars: dict[str, bool] = {}
    skip_dirs = {"node_modules", ".git", ".venv", "venv", "dist", "build", "__pycache__", ".next"}

    for root, dirs, files in os.walk(repo_path):
        dirs[:] = [d for d in dirs if d not in skip_dirs]
        for fname in sorted(files):
            if not fname.endswith((".yaml", ".yml")):
                continue
            if fname in ("docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml", "ontology.yaml"):
                continue
            fpath = Path(root) / fname
            try:
                docs = list(yaml.safe_load_all(fpath.read_text(encoding="utf-8", errors="ignore")))
            except yaml.YAMLError:
                continue
            rel = str(fpath.relative_to(repo_path))
            for doc in docs:
                if not isinstance(doc, dict):
                    continue
                kind = str(doc.get("kind") or "")
                meta = doc.get("metadata") or {}
                name = str(meta.get("name") or "")
                if kind == "ConfigMap" and isinstance(doc.get("data"), dict):
                    for k in doc["data"].keys():
                        if str(k).isupper():
                            env_vars[str(k)] = True
                elif kind in ("Deployment", "StatefulSet", "DaemonSet") and name:
                    services[name] = {"name": name, "tier": "k8s-workload", "source": rel}
                    containers = (
                        ((doc.get("spec") or {}).get("template") or {}).get("spec") or {}
                    ).get("containers") or []
                    for c in containers:
                        if not isinstance(c, dict):
                            continue
                        for env in c.get("env") or []:
                            if not isinstance(env, dict):
                                continue
                            ename = str(env.get("name") or "")
                            if ename and ename.isupper():
                                env_vars[ename] = True
                            evalue = str(env.get("value") or "")
                            for m in _SVC_REF_RE.findall(evalue):
                                if m != name and m not in ("localhost", "127.0.0.1"):
                                    deps.append((name, m))
                                    services.setdefault(m, {"name": m, "tier": "k8s-workload", "source": rel})
    return services, deps, env_vars


def _parse_env_vars(repo_path: Path) -> dict[str, bool]:
    """Collect known active environment variables from .env.example / compose."""
    active_vars: dict[str, bool] = {}
    for candidate in (".env.example", ".env.template", ".env.sample"):
        p = repo_path / candidate
        if not p.is_file():
            continue
        for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key = line.split("=", 1)[0].strip()
            if key and key.isupper():
                active_vars[key] = True
    return active_vars


def _collect_git_commits(repo_path: Path, limit: int = 35) -> list[dict[str, Any]]:
    if not (repo_path / ".git").exists():
        return []
    proc = subprocess.run(
        ["git", "-C", str(repo_path), "log", f"-n{limit}", "--pretty=format:__C__%h|%an|%ct|%s", "--name-status"],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        return []
    commits: list[dict[str, Any]] = []
    cur: dict[str, Any] | None = None
    for line in proc.stdout.splitlines():
        if line.startswith("__C__"):
            if cur is not None:
                commits.append(cur)
            parts = line[5:].split("|", 3)
            sha, author, epoch_s, msg = (parts + ["", "", "0", ""])[:4]
            cur = {
                "sha": sha,
                "author": author,
                "epoch": int(epoch_s) if epoch_s.isdigit() else 0,
                "message": scrub_text(msg)[0],
                "files": [],
            }
        elif cur is not None and line.strip():
            cols = line.split("\t")
            if len(cols) >= 2:
                status = cols[0][0]
                path = cols[-1]
                cur["files"].append((status, path))
    if cur is not None:
        commits.append(cur)
    return commits


def _find_markdown_docs(repo_path: Path) -> list[Path]:
    found: list[Path] = []
    skip_dirs = {"node_modules", ".git", ".venv", "venv", "dist", "build", "__pycache__", ".next"}
    for root, dirs, files in os.walk(repo_path):
        dirs[:] = [d for d in dirs if d not in skip_dirs]
        for fname in sorted(files):
            if not fname.endswith(".md"):
                continue
            rel = Path(root).relative_to(repo_path) / fname
            rel_s = str(rel).lower()
            if "runbook" in rel_s or "docs/" in rel_s or fname.lower() == "readme.md":
                found.append(Path(root) / fname)
        if len(found) >= 40:
            break
    return found[:40]


def scan_repository(repo_path: str | Path, output_store: str | Path) -> dict[str, Any]:
    """Scan a real local repository into a fresh Relate .rl graph store and audit drift."""
    root = Path(repo_path).resolve()
    if not root.is_dir():
        raise FileNotFoundError(f"Repository directory does not exist: {root}")

    out_path = Path(output_store)
    if out_path.exists():
        if out_path.is_dir():
            raise IsADirectoryError(f"Output store path is an existing directory: {out_path}")
        out_path.unlink()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    services, deps = _parse_compose(root)
    k8s_svcs, k8s_deps, k8s_vars = _parse_kubernetes_manifests(root)
    for k, v in k8s_svcs.items():
        services.setdefault(k, v)
    deps.extend(k8s_deps)
    if not services:
        services[root.name] = {"name": root.name, "tier": "application", "source": "repo-root"}
    else:
        services.setdefault(root.name, {"name": root.name, "tier": "repo-root", "source": "repo-root"})

    active_vars = _parse_env_vars(root)
    active_vars.update(k8s_vars)
    commits = _collect_git_commits(root)
    md_files = _find_markdown_docs(root)

    with OpsGraphDB(out_path) as db:
        # 1. Services & dependencies
        for svc in services.values():
            db.execute(
                "MERGE (s:Service {name: $name}) SET s.tier = $tier, s.source = $source",
                svc,
            )
        for src_svc, dst_svc in deps:
            db.execute(
                "MATCH (a:Service {name: $a}), (b:Service {name: $b}) MERGE (a)-[:DEPENDS_ON]->(b)",
                {"a": src_svc, "b": dst_svc},
            )

        # 2. ConfigVars
        for var_name, active in active_vars.items():
            db.execute(
                "MERGE (v:ConfigVar {name: $name}) SET v.active_at_head = $active, v.breaking = false",
                {"name": var_name, "active": active},
            )

        # 3. Commits & CodePaths
        seen_paths: set[str] = set()
        for c in commits:
            db.execute(
                "MERGE (c:Commit {name: $sha}) SET c.sha = $sha, c.author = $author, c.epoch = $epoch, c.message = $message",
                {"sha": c["sha"], "author": c["author"], "epoch": c["epoch"], "message": c["message"]},
            )
            db.execute(
                "MATCH (c:Commit {name: $sha}), (s:Service {name: $svc}) MERGE (c)-[:DEPLOYED_TO]->(s)",
                {"sha": c["sha"], "svc": root.name},
            )
            for status, fpath in c["files"][:15]:
                exists = (root / fpath).exists()
                change_kind = {"D": "DELETED", "R": "RENAMED", "A": "ADDED"}.get(status, "MODIFIED")
                seen_paths.add(fpath)
                db.execute(
                    "MERGE (p:CodePath {name: $path}) SET p.path = $path, p.exists_at_head = $exists",
                    {"path": fpath, "exists": exists},
                )
                db.execute(
                    "MATCH (c:Commit {name: $sha}), (p:CodePath {name: $path}) "
                    "MERGE (c)-[:TOUCHED_PATH {change_kind: $ck}]->(p)",
                    {"sha": c["sha"], "path": fpath, "ck": change_kind},
                )

        # 4. Markdown runbooks & docs
        for md_path in md_files:
            rel = str(md_path.relative_to(root))
            raw_text = md_path.read_text(encoding="utf-8", errors="ignore")
            clean_body, _ = scrub_text(raw_text[:4000])
            rb_name = _slug(rel.removesuffix(".md"))
            title_line = next((ln.lstrip("# ").strip() for ln in clean_body.splitlines() if ln.strip().startswith("#")), rb_name)

            file_refs = sorted(set(_FILE_REF_RE.findall(raw_text)))[:20]
            var_refs = sorted({
                v for v in _ENV_REF_RE.findall(raw_text)
                if v not in _IGNORED_VARS and any(h in v for h in _ENV_HINT_TOKENS)
            })[:20]

            # Determine service association by name match or default to repo root
            matched_svc = next((s for s in services if s != root.name and s in rel.lower()), root.name)
            broken = False

            for fref in file_refs:
                exists = (root / fref).exists()
                if not exists:
                    broken = True
                if fref not in seen_paths:
                    seen_paths.add(fref)
                    db.execute(
                        "MERGE (p:CodePath {name: $path}) SET p.path = $path, p.exists_at_head = $exists",
                        {"path": fref, "exists": exists},
                    )

            for vref in var_refs:
                if active_vars and vref not in active_vars:
                    broken = True
                db.execute(
                    "MERGE (v:ConfigVar {name: $name}) ON CREATE SET v.active_at_head = $active, v.breaking = false",
                    {"name": vref, "active": (vref in active_vars) if active_vars else True},
                )

            drift_status = "DRIFTED" if broken else "VERIFIED"
            vec = embed_text(f"{title_line} {clean_body[:1200]}")
            db.execute(
                f"""
                MERGE (r:Runbook {{name: $name}})
                SET r.title = $title,
                    r.source_path = $rel,
                    r.drift_status = $status,
                    r.severity = 'high',
                    r.last_verified_epoch = 0,
                    r.body = $body,
                    r.embedding = vector($vec, {EMBEDDING_DIM}, FLOAT32)
                """,
                {
                    "name": rb_name,
                    "title": title_line[:160],
                    "rel": rel,
                    "status": drift_status,
                    "body": clean_body,
                    "vec": vec,
                },
            )
            db.execute(
                "MATCH (r:Runbook {name: $rb}), (s:Service {name: $svc}) MERGE (r)-[:GUARDS]->(s)",
                {"rb": rb_name, "svc": matched_svc},
            )
            for fref in file_refs:
                db.execute(
                    "MATCH (r:Runbook {name: $rb}), (p:CodePath {name: $p}) MERGE (r)-[:REFERENCES_PATH]->(p)",
                    {"rb": rb_name, "p": fref},
                )
            for vref in var_refs:
                db.execute(
                    "MATCH (r:Runbook {name: $rb}), (v:ConfigVar {name: $v}) MERGE (r)-[:REFERENCES_VAR]->(v)",
                    {"rb": rb_name, "v": vref},
                )

        db.execute("CREATE VECTOR INDEX runbook_embed IF NOT EXISTS FOR (r:Runbook) ON r.embedding WITH [r.drift_status, r.severity]")
        db.execute("CREATE FULLTEXT INDEX runbook_fts IF NOT EXISTS FOR (r:Runbook) ON EACH [r.title, r.body]")

        drift_report = audit_runbook_drift(db)
        counts_res = db.query_readonly("MATCH (n) RETURN labels(n)[0] AS label, count(*) AS cnt ORDER BY cnt DESC")

    return {
        "repository": str(root),
        "output_store": str(out_path),
        "store_bytes": out_path.stat().st_size if out_path.exists() else 0,
        "node_counts": {row["label"]: row["cnt"] for row in counts_res.rows},
        "drift_summary": {
            "total_runbooks": drift_report["total_runbooks"],
            "drifted_runbook_count": drift_report["drifted_runbook_count"],
            "finding_count": drift_report["finding_count"],
            "sample_findings": drift_report["findings"][:5],
        },
    }
