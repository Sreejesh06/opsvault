"""Transactional self-healing for drifted runbooks and bidirectional Markdown-Vault sync."""

from __future__ import annotations

import difflib
import re
import time
from pathlib import Path
from typing import Any

import yaml

from opsvault.db import OpsGraphDB
from opsvault.embeddings import EMBEDDING_DIM, embed_text, synthesize_postmortem_note
from opsvault.scrubber import scrub_text


def _slug(val: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]+", "-", val).strip("-").lower()


def _replace_wikilinks(items: Any, old_ref: str, new_ref: str) -> list[str]:
    if not isinstance(items, list):
        return [new_ref]
    out: list[str] = []
    replaced = False
    for item in items:
        if isinstance(item, str) and item.strip() == old_ref:
            if new_ref not in out:
                out.append(new_ref)
            replaced = True
        else:
            out.append(item)
    if not replaced and new_ref not in out:
        out.append(new_ref)
    return out


def heal_runbook(
    db: OpsGraphDB,
    runbook_name: str,
    vault_dir: Path | str | None = Path("vault"),
    apply: bool = False,
) -> dict[str, Any]:
    """Rehearse or commit edge rewiring for a drifted runbook and generate a unified Markdown diff."""
    rb_rows = db.query_readonly(
        "MATCH (r:Runbook {name: $rb}) RETURN r.name AS name, r.title AS title, r.body AS body, r.drift_status AS drift_status",
        {"rb": runbook_name},
    ).rows
    if not rb_rows:
        raise ValueError(f"Runbook '{runbook_name}' not found.")
    rb_row = rb_rows[0]

    broken_vars = db.query_readonly(
        """
        MATCH (r:Runbook {name: $rb})-[:REFERENCES_VAR]->(v:ConfigVar)
        OPTIONAL MATCH (c:Commit)-[cv:CHANGED_VAR]->(v)
        WHERE v.active_at_head = false OR cv.new_name IS NOT NULL
        RETURN v.name AS old_var, coalesce(nullif(v.replaced_by, ''), cv.new_name, '') AS new_var
        """,
        {"rb": runbook_name},
    ).rows
    broken_paths = db.query_readonly(
        """
        MATCH (r:Runbook {name: $rb})-[:REFERENCES_PATH]->(p:CodePath)
        OPTIONAL MATCH (c:Commit)-[tp:TOUCHED_PATH]->(p)
        WHERE p.exists_at_head = false OR tp.new_path IS NOT NULL
        RETURN p.name AS old_cp_id, p.path AS old_path,
               coalesce(nullif(p.replaced_by, ''), tp.new_path, '') AS new_path
        """,
        {"rb": runbook_name},
    ).rows

    var_fixes = [r for r in broken_vars if r.get("new_var")]
    path_fixes = [r for r in broken_paths if r.get("new_path")]
    if not var_fixes and not path_fixes:
        return {
            "runbook": runbook_name,
            "status": str(rb_row["drift_status"]),
            "healable": False,
            "message": "No automated replacement mappings found for this runbook.",
        }

    # Build healed Markdown content & unified diff
    vault_path = Path(vault_dir) / "Runbook" / f"{runbook_name}.md" if vault_dir else None
    if vault_path and vault_path.is_file():
        original_md = vault_path.read_text(encoding="utf-8")
        parts = original_md.split("---", 2)
        fm = yaml.safe_load(parts[1]) if len(parts) >= 3 else {"type": "Runbook", "name": runbook_name}
        body = parts[2].lstrip("\n") if len(parts) >= 3 else str(rb_row.get("body") or "")
    else:
        original_md = f"---\ntype: Runbook\nname: {runbook_name}\ndrift_status: {rb_row['drift_status']}\n---\n\n{rb_row.get('body', '')}\n"
        fm = {"type": "Runbook", "name": runbook_name, "title": rb_row.get("title", runbook_name)}
        body = str(rb_row.get("body") or "")

    now_epoch = int(time.time())
    fm["drift_status"] = "VERIFIED"
    fm["last_verified_epoch"] = now_epoch

    new_body = body
    statements: list[tuple[str, dict[str, Any]]] = []

    for vf in var_fixes:
        old_v, new_v = str(vf["old_var"]), str(vf["new_var"])
        fm["REFERENCES_VAR"] = _replace_wikilinks(fm.get("REFERENCES_VAR"), f"[[ConfigVar/{old_v}]]", f"[[ConfigVar/{new_v}]]")
        new_body = new_body.replace(old_v, new_v)
        statements.append(
            (
                """
                MATCH (r:Runbook {name: $rb})-[rel:REFERENCES_VAR]->(oldv:ConfigVar {name: $old_v})
                MERGE (newv:ConfigVar {name: $new_v})
                ON CREATE SET newv.active_at_head = true, newv.breaking = false, newv.replaced_by = ''
                DELETE rel
                MERGE (r)-[:REFERENCES_VAR]->(newv)
                """,
                {"rb": runbook_name, "old_v": old_v, "new_v": new_v},
            )
        )

    for pf in path_fixes:
        old_id, old_p, new_p = str(pf["old_cp_id"]), str(pf["old_path"]), str(pf["new_path"])
        new_id = f"cp-{_slug(new_p)}"
        fm["REFERENCES_PATH"] = _replace_wikilinks(fm.get("REFERENCES_PATH"), f"[[CodePath/{old_id}]]", f"[[CodePath/{new_id}]]")
        new_body = new_body.replace(old_p, new_p)
        statements.append(
            (
                """
                MATCH (r:Runbook {name: $rb})-[rel:REFERENCES_PATH]->(oldp:CodePath {name: $old_id})
                MERGE (newp:CodePath {name: $new_id})
                ON CREATE SET newp.path = $new_p, newp.exists_at_head = true, newp.replaced_by = ''
                DELETE rel
                MERGE (r)-[:REFERENCES_PATH]->(newp)
                """,
                {"rb": runbook_name, "old_id": old_id, "new_id": new_id, "new_p": new_p},
            )
        )

    new_vec = embed_text(f"{rb_row.get('title', '')} {new_body}")
    statements.append(
        (
            f"""
            MATCH (r:Runbook {{name: $rb}})
            SET r.drift_status = 'VERIFIED',
                r.last_verified_epoch = $epoch,
                r.body = $body,
                r.embedding = vector($vec, {EMBEDDING_DIM}, FLOAT32)
            """,
            {"rb": runbook_name, "epoch": now_epoch, "body": new_body.strip(), "vec": new_vec},
        )
    )

    healed_md = f"---\n{yaml.safe_dump(fm, sort_keys=False, allow_unicode=True).strip()}\n---\n\n{new_body.strip()}\n"
    diff_text = "".join(
        difflib.unified_diff(
            original_md.splitlines(keepends=True),
            healed_md.splitlines(keepends=True),
            fromfile=f"a/vault/Runbook/{runbook_name}.md",
            tofile=f"b/vault/Runbook/{runbook_name}.md",
        )
    )

    verify_cypher = (
        "MATCH (r:Runbook {name: $rb}) "
        "OPTIONAL MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar) WHERE v.active_at_head = false "
        "OPTIONAL MATCH (r)-[:REFERENCES_PATH]->(p:CodePath) WHERE p.exists_at_head = false "
        "RETURN r.drift_status AS status, count(DISTINCT v) + count(DISTINCT p) AS broken_refs"
    )

    if apply:
        tx_res = db.commit_transaction(statements, verify_cypher=verify_cypher, verify_params={"rb": runbook_name})
        vault_synced = False
        if vault_path and vault_path.parent.is_dir():
            vault_path.write_text(healed_md, encoding="utf-8")
            vault_synced = True
        return {
            "runbook": runbook_name,
            "applied": True,
            "rolled_back": False,
            "bookmark": tx_res["bookmark"],
            "verified": tx_res["verified"],
            "vault_synced": vault_synced,
            "var_fixes": var_fixes,
            "path_fixes": path_fixes,
            "diff": diff_text,
        }

    rehearsal = db.rehearse_transaction(statements, verify_cypher=verify_cypher, verify_params={"rb": runbook_name})
    return {
        "runbook": runbook_name,
        "applied": False,
        "rolled_back": True,
        "before": rehearsal["before"],
        "during_transaction": rehearsal["during_transaction"],
        "after_rollback": rehearsal["after_rollback"],
        "var_fixes": var_fixes,
        "path_fixes": path_fixes,
        "diff": diff_text,
    }


def record_postmortem(
    db: OpsGraphDB,
    incident_id: str,
    root_service: str,
    commit_sha: str,
    summary: str,
    runbook_name: str,
    explained_services: list[str] | None = None,
    vault_dir: Path | str | None = None,
) -> dict[str, Any]:
    """Commit a scrubbed incident postmortem to Relate and optionally sync vault/Incident/*.md."""
    clean_summary, redactions = scrub_text(summary)
    body, generator = synthesize_postmortem_note(
        incident_id=incident_id,
        root_service=root_service,
        commit_sha=commit_sha,
        summary=clean_summary,
        runbook_name=runbook_name,
        explained_services=explained_services or [root_service],
    )
    now_epoch = int(time.time())
    vec = embed_text(f"{incident_id} {root_service} {clean_summary}")
    title = f"Postmortem {incident_id}: {root_service}"

    res = db.commit_transaction(
        statements=[
            (
                f"""
                MERGE (s:Service {{name: $root_service}})
                MERGE (c:Commit {{name: $commit_sha}})
                ON CREATE SET c.sha = $commit_sha, c.author = 'sre-agent', c.epoch = $epoch, c.message = $summary
                MERGE (i:Incident {{name: $inc_id}})
                SET i.title = $title,
                    i.severity = 'high',
                    i.mttr_minutes = 12,
                    i.epoch = $epoch,
                    i.body = $body,
                    i.embedding = vector($vec, {EMBEDDING_DIM}, FLOAT32)
                MERGE (i)-[:CAUSED_BY]->(c)
                MERGE (i)-[:IMPACTED_SERVICE]->(s)
                WITH i
                OPTIONAL MATCH (r:Runbook {{name: $rb}})
                FOREACH (_ IN CASE WHEN r IS NOT NULL THEN [1] ELSE [] END |
                    MERGE (i)-[:RESOLVED_WITH]->(r)
                )
                """,
                {
                    "inc_id": incident_id,
                    "title": title,
                    "root_service": root_service,
                    "commit_sha": commit_sha,
                    "summary": clean_summary,
                    "epoch": now_epoch,
                    "body": body,
                    "vec": vec,
                    "rb": runbook_name,
                },
            )
        ],
        verify_cypher="MATCH (i:Incident {name: $inc_id}) RETURN i.name AS incident, i.title AS title",
        verify_params={"inc_id": incident_id},
    )

    vault_file: str | None = None
    if vault_dir:
        vdir = Path(vault_dir) / "Incident"
        if vdir.is_dir():
            fm: dict[str, Any] = {
                "type": "Incident",
                "name": incident_id,
                "title": title,
                "severity": "high",
                "mttr_minutes": 12,
                "epoch": now_epoch,
                "CAUSED_BY": [f"[[Commit/{commit_sha}]]"],
                "IMPACTED_SERVICE": [f"[[Service/{root_service}]]"],
            }
            if runbook_name:
                fm["RESOLVED_WITH"] = [f"[[Runbook/{runbook_name}]]"]
            md_path = vdir / f"{incident_id}.md"
            md_path.write_text(
                f"---\n{yaml.safe_dump(fm, sort_keys=False, allow_unicode=True).strip()}\n---\n\n{body.strip()}\n",
                encoding="utf-8",
            )
            vault_file = str(md_path)

    return {
        "incident_id": incident_id,
        "generator": generator,
        "scrubbed_redactions": redactions,
        "bookmark": res["bookmark"],
        "verified": res["verified"],
        "vault_file": vault_file,
    }
