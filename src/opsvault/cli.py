"""CLI entrypoint for OpsVault (`opsvault`)."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import click
from rich.console import Console
from rich.table import Table

from opsvault.db import OpsGraphDB, ReadOnlyBoundaryError
from opsvault.drift import audit_runbook_drift, format_github_actions_annotations
from opsvault.healer import heal_runbook
from opsvault.ingestors import ingest_payload
from opsvault.preflight import preflight_change
from opsvault.scanner import scan_repository
from opsvault.triage import triage_storm

console = Console()


def _print_json(data: object) -> None:
    click.echo(json.dumps(data, indent=2, default=str))


@click.group()
@click.option(
    "-d",
    "--database",
    default="data/opsvault.rl",
    show_default=True,
    help="Path to Relate .rl file or directory store.",
)
@click.pass_context
def main(ctx: click.Context, database: str) -> None:
    """OpsVault: Embedded SRE causal graph and living Markdown runbook vault."""
    ctx.ensure_object(dict)
    ctx.obj["database"] = database


@main.command()
@click.option("--json", "as_json", is_flag=True, help="Emit machine-readable JSON.")
@click.pass_context
def stats(ctx: click.Context, as_json: bool) -> None:
    """Show graph node/relationship inventory and Relate index status."""
    with OpsGraphDB(ctx.obj["database"], read_only=True) as db:
        nodes = db.query_readonly(
            "MATCH (n) RETURN labels(n)[0] AS label, count(*) AS cnt ORDER BY cnt DESC"
        )
        rels = db.query_readonly(
            "MATCH ()-[r]->() RETURN type(r) AS rel, count(*) AS cnt ORDER BY cnt DESC"
        )
        drift_counts = db.query_readonly(
            "MATCH (r:Runbook) RETURN r.drift_status AS status, count(*) AS cnt ORDER BY cnt DESC"
        )
        indexes = db.query_readonly("SHOW INDEXES YIELD name, type, entityType RETURN name, type, entityType")

    payload = {
        "database": ctx.obj["database"],
        "nodes": nodes.rows,
        "relationships": rels.rows,
        "runbook_status": drift_counts.rows,
        "indexes": indexes.rows,
        "query_ms": round(nodes.elapsed_ms + rels.elapsed_ms, 3),
    }
    if as_json:
        _print_json(payload)
        return

    tbl = Table(title=f"OpsVault Store ({ctx.obj['database']})")
    tbl.add_column("Label", style="cyan")
    tbl.add_column("Count", justify="right", style="green")
    for row in nodes.rows:
        tbl.add_row(str(row["label"]), str(row["cnt"]))
    console.print(tbl)
    console.print(f"Indexes: {', '.join(str(i['name']) for i in indexes.rows)}")


@main.command()
@click.option("--storm", required=True, help="Alert storm window ID (e.g. storm-01).")
@click.option("--symptom", default=None, help="Optional override symptom text for vector retrieval.")
@click.option("--json", "as_json", is_flag=True, help="Emit machine-readable JSON.")
@click.pass_context
def triage(ctx: click.Context, storm: str, symptom: str | None, as_json: bool) -> None:
    """Collapse cascading alerts to upstream root commits and retrieve verified runbooks."""
    with OpsGraphDB(ctx.obj["database"], read_only=True) as db:
        result = triage_storm(db, window_id=storm, symptom_override=symptom)

    if as_json:
        _print_json(result)
        return

    rc = result["root_cause"]
    console.print(
        f"[bold green]Root Cause:[/bold green] [cyan]{rc['service']}[/cyan] "
        f"(commit [yellow]{rc['commit_sha']}[/yellow] by {rc['commit_author']})\n"
        f"Explains [bold]{rc['explained_service_count']}/{result['alerted_service_count']}[/bold] "
        f"alerted services ({result['alert_count']} coalesced alerts, coverage={rc['storm_coverage_ratio']:.0%}, "
        f"max hops={rc['max_cascade_hops']}) in [bold]{result['total_latency_ms']} ms[/bold]."
    )
    console.print(f"Commit message: {rc['commit_message']}\n")

    if result["recommended_runbooks"]:
        top = result["recommended_runbooks"][0]
        console.print(
            f"[bold green]Recommended VERIFIED Runbook:[/bold green] {top['runbook']} "
            f"(score={top['combined_score']}, vec={top['vec_score']}, topo_bonus={top['topology_bonus']})"
        )
    for q in result["quarantined_drifted_runbooks"]:
        console.print(
            f"[bold red]Quarantined DRIFTED Trap:[/bold red] {q['runbook']} "
            f"(cosine={q['vec_score']}) — {q['reason']}"
        )


@main.command("audit-drift")
@click.option("--service", default=None, help="Filter runbooks guarding a specific service.")
@click.option("--ci", is_flag=True, help="Emit GitHub Actions ::error annotations and exit 1 if drift is found.")
@click.option("--json", "as_json", is_flag=True, help="Emit machine-readable JSON.")
@click.pass_context
def audit_drift(ctx: click.Context, service: str | None, ci: bool, as_json: bool) -> None:
    """Detect direct and multi-hop transitive runbook drift against commits at HEAD."""
    with OpsGraphDB(ctx.obj["database"], read_only=True) as db:
        report = audit_runbook_drift(db, service_filter=service)

    if ci:
        for line in format_github_actions_annotations(report["findings"]):
            click.echo(line)
        if report["finding_count"] > 0:
            sys.exit(1)
        return

    if as_json:
        _print_json(report)
        return

    tbl = Table(
        title=(
            f"Runbook Drift Audit ({report['drifted_runbook_count']}/{report['total_runbooks']} drifted, "
            f"{report['query_timings_ms']} ms)"
        )
    )
    tbl.add_column("Runbook", style="yellow")
    tbl.add_column("Kind", style="red")
    tbl.add_column("Broken Symbol")
    tbl.add_column("Commit", style="cyan")
    tbl.add_column("Replacement", style="green")
    for f in report["findings"]:
        tbl.add_row(
            f["runbook"],
            f["drift_kind"],
            f["target_symbol"],
            f["breaking_commit"],
            f["suggested_replacement"] or "-",
        )
    console.print(tbl)


@main.command()
@click.argument("repo_path", type=click.Path(exists=True, file_okay=False, path_type=Path))
@click.option("-o", "--output", default="data/scanned.rl", show_default=True, help="Output .rl store path.")
@click.option("--json", "as_json", is_flag=True, help="Emit machine-readable JSON.")
def scan(repo_path: Path, output: str, as_json: bool) -> None:
    """Scan any real local Git repo + Compose manifests + Markdown docs into a Relate .rl store."""
    summary = scan_repository(repo_path, output)
    if as_json:
        _print_json(summary)
        return
    console.print(
        f"Scanned [cyan]{summary['repository']}[/cyan] -> [green]{summary['output_store']}[/green] "
        f"({summary['store_bytes']} bytes)"
    )
    console.print(f"Nodes: {summary['node_counts']}")
    console.print(
        f"Runbooks: {summary['drift_summary']['total_runbooks']} total, "
        f"{summary['drift_summary']['drifted_runbook_count']} drifted."
    )


@main.command()
@click.option("--runbook", required=True, help="Runbook name to patch.")
@click.option("--fix-var", required=True, help="Replacement mapping OLD_VAR=NEW_VAR.")
@click.option("--commit", "do_commit", is_flag=True, help="Commit instead of rolling back dry-run.")
@click.option("--json", "as_json", is_flag=True, help="Emit machine-readable JSON.")
@click.pass_context
def rehearse(ctx: click.Context, runbook: str, fix_var: str, do_commit: bool, as_json: bool) -> None:
    """Rehearse a runbook drift patch inside an explicit Relate transaction (rollback or commit)."""
    if "=" not in fix_var:
        raise click.BadParameter("Expected OLD_VAR=NEW_VAR", param_hint="--fix-var")
    old_var, new_var = [part.strip() for part in fix_var.split("=", 1)]

    statements = [
        (
            """
            MATCH (r:Runbook {name: $rb})-[rel:REFERENCES_VAR]->(oldv:ConfigVar {name: $old_var})
            MERGE (newv:ConfigVar {name: $new_var})
            ON CREATE SET newv.active_at_head = true, newv.breaking = false
            DELETE rel
            MERGE (r)-[:REFERENCES_VAR]->(newv)
            SET r.drift_status = 'VERIFIED'
            """,
            {"rb": runbook, "old_var": old_var, "new_var": new_var},
        )
    ]
    verify_cypher = (
        "MATCH (r:Runbook) "
        "RETURN sum(CASE WHEN r.drift_status = 'DRIFTED' THEN 1 ELSE 0 END) AS drifted_count, "
        "sum(CASE WHEN r.drift_status = 'VERIFIED' THEN 1 ELSE 0 END) AS verified_count"
    )

    with OpsGraphDB(ctx.obj["database"]) as db:
        if do_commit:
            res = db.commit_transaction(statements, verify_cypher=verify_cypher)
        else:
            res = db.rehearse_transaction(statements, verify_cypher=verify_cypher)

    if as_json:
        _print_json(res)
        return
    console.print_json(data=res)


@main.command()
@click.argument("cypher")
@click.option("--allow-writes", is_flag=True, help="Bypass planner read-only safety gate.")
@click.option("--json", "as_json", is_flag=True, help="Emit machine-readable JSON.")
@click.pass_context
def query(ctx: click.Context, cypher: str, allow_writes: bool, as_json: bool) -> None:
    """Run a Cypher query guarded by Relate's planner classifier (conn.classify)."""
    with OpsGraphDB(ctx.obj["database"], read_only=not allow_writes) as db:
        try:
            res = db.execute(cypher) if allow_writes else db.query_readonly(cypher)
        except ReadOnlyBoundaryError as exc:
            if as_json:
                _print_json({"blocked": True, "error": str(exc)})
            else:
                console.print(f"[bold red]Blocked by Relate Planner Gate:[/bold red] {exc}")
            sys.exit(2)

    if as_json:
        _print_json(res.to_dict())
        return
    console.print_json(data=res.to_dict())


@main.command()
@click.argument("payload_file", type=click.Path(exists=True, dir_okay=False, path_type=Path))
@click.option("--format", "fmt", default=None, help="Optional override: sentry | alertmanager | pagerduty | otlp.")
@click.option("--window", default=None, help="Storm window ID override.")
@click.option("--json", "as_json", is_flag=True, help="Emit machine-readable JSON.")
@click.pass_context
def ingest(ctx: click.Context, payload_file: Path, fmt: str | None, window: str | None, as_json: bool) -> None:
    """Ingest a live Sentry, Alertmanager, PagerDuty v2, or OTLP JSON payload and triage it."""
    payload = json.loads(payload_file.read_text(encoding="utf-8"))
    with OpsGraphDB(ctx.obj["database"]) as db:
        result = ingest_payload(db, payload, fmt=fmt, window_id=window)

    if as_json:
        _print_json(result)
        return

    rc = result.get("root_cause", {})
    console.print(
        f"[bold green]Ingested ({result.get('format')})[/bold green] "
        f"[dim](scrubbed {result.get('scrubbed_redactions', 0)} secrets)[/dim]\n"
        f"Root Cause: [cyan]{rc.get('service')}[/cyan] (commit [yellow]{rc.get('commit_sha')}[/yellow])"
    )
    if result.get("recommended_runbooks"):
        top = result["recommended_runbooks"][0]
        console.print(f"Verified Runbook: [green]{top['runbook']}[/green] (score={top['combined_score']})")


@main.command()
@click.option("--runbook", default=None, help="Specific drifted runbook name to heal.")
@click.option("--all", "heal_all", is_flag=True, help="Heal all drifted runbooks with known replacements.")
@click.option("--apply", is_flag=True, help="Commit graph edges and update vault/Runbook/*.md files.")
@click.option("--vault", default="vault", show_default=True, help="Markdown vault root for bidirectional sync.")
@click.option("--json", "as_json", is_flag=True, help="Emit machine-readable JSON.")
@click.pass_context
def heal(ctx: click.Context, runbook: str | None, heal_all: bool, apply: bool, vault: str, as_json: bool) -> None:
    """Rehearse or apply self-healing patches to drifted runbooks with unified Markdown diffs."""
    if not runbook and not heal_all:
        raise click.UsageError("Specify --runbook <name> or --all.")
    with OpsGraphDB(ctx.obj["database"]) as db:
        targets = [runbook] if runbook else audit_runbook_drift(db)["drifted_runbooks"]
        results = [heal_runbook(db, rb, vault_dir=Path(vault), apply=apply) for rb in targets]

    if as_json:
        _print_json(results if heal_all else results[0])
        return

    for item in results:
        mode = "[green]APPLIED[/green]" if item.get("applied") else "[yellow]DRY-RUN (ROLLED BACK)[/yellow]"
        console.print(f"{mode} {item['runbook']}")
        if item.get("diff"):
            click.echo(item["diff"])


@main.command()
@click.option("--service", required=True, help="Target service being modified in the proposed change.")
@click.option(
    "--rename-var",
    default=None,
    help="Simulated config var rename in OLD=NEW format (e.g. AUTH_KEYSET_REFRESH_SEC=OIDC_RING_TTL_MS).",
)
@click.option("--delete-path", default=None, help="Simulated code path deletion (e.g. src/auth/jwks.ts).")
@click.option("--summary", default="", help="Change description used for Historical Outage Deja-Vu matching.")
@click.option("--json", "as_json", is_flag=True, help="Emit machine-readable JSON.")
@click.pass_context
def preflight(
    ctx: click.Context,
    service: str,
    rename_var: str | None,
    delete_path: str | None,
    summary: str,
    as_json: bool,
) -> None:
    """Simulate a proposed change inside an uncommitted Relate transaction and roll back."""
    parsed_rename: tuple[str, str] | None = None
    if rename_var:
        if "=" not in rename_var:
            raise click.UsageError("--rename-var must be in OLD=NEW format.")
        old_var, new_var = rename_var.split("=", 1)
        parsed_rename = (old_var.strip(), new_var.strip())

    try:
        with OpsGraphDB(ctx.obj["database"], read_only=False) as db:
            result = preflight_change(
                db,
                service=service,
                rename_var=parsed_rename,
                delete_path=delete_path,
                summary=summary,
            )
    except ValueError as exc:
        if as_json:
            _print_json({"error": str(exc)})
        else:
            console.print(f"[bold red]Preflight Error:[/bold red] {exc}")
        sys.exit(2)

    if as_json:
        _print_json(result)
        return

    verdict = result["verdict"]
    color = "red" if verdict.startswith("BLOCK") else "yellow" if verdict.startswith("WARN") else "green"
    blast = result["blast_radius"]
    console.print(f"\n[bold {color}]Preflight Verdict: {verdict}[/bold {color}]")
    console.print(result["verdict_reason"])
    console.print(
        f"Blast Radius: [cyan]{blast['downstream_count']}[/cyan] downstream service(s) | "
        f"Edge Exposed: [magenta]{len(blast['edge_exposed'])}[/magenta] | "
        f"Collateral Teams: [yellow]{len(blast['collateral_teams_woken_without_graph'])}[/yellow] | "
        f"Rolled Back: [green]{result['rolled_back']}[/green] ({result['elapsed_ms']} ms)\n"
    )
    if result["newly_broken_runbooks"]:
        table = Table(title="Newly Broken Runbooks (Detected Inside Transaction)")
        table.add_column("Runbook", style="red")
        table.add_column("Service", style="cyan")
        table.add_column("Kind")
        table.add_column("Symbol")
        table.add_column("Replacement", style="green")
        for item in result["newly_broken_runbooks"]:
            table.add_row(
                item["runbook"],
                item["service"],
                item["drift_kind"],
                item["target_symbol"],
                item["suggested_replacement"] or "-",
            )
        console.print(table)
    if result["historical_dejavu"]:
        dv_table = Table(title="Historical Outage Deja-Vu (incident_embed VECTOR INDEX)")
        dv_table.add_column("Incident", style="cyan")
        dv_table.add_column("Title")
        dv_table.add_column("Severity")
        dv_table.add_column("MTTR (m)", justify="right")
        dv_table.add_column("Score", justify="right")
        for inc in result["historical_dejavu"]:
            dv_table.add_row(
                inc["incident"],
                inc["title"],
                inc["severity"],
                str(inc["mttr_minutes"]),
                f"{inc['similarity_score']:.3f}",
            )
        console.print(dv_table)


@main.command()
@click.option("--bolt", default=7687, show_default=True, help="Bolt protocol port.")
@click.option("--http", default=7474, show_default=True, help="HTTP Query API port.")
@click.option("--mcp", default=7475, show_default=True, help="Streamable HTTP MCP port.")
@click.pass_context
def serve(ctx: click.Context, bolt: int, http: int, mcp: int) -> None:
    """Launch Relate's single-process Bolt + HTTP + MCP server over the OpsVault store."""
    relate_bin = shutil.which("relate") or str(Path.home() / ".local" / "bin" / "relate")
    cmd = [
        relate_bin,
        "serve",
        "--database",
        str(ctx.obj["database"]),
        "--bolt",
        str(bolt),
        "--http",
        str(http),
        "--mcp",
        str(mcp),
    ]
    console.print(f"Starting Relate server: {' '.join(cmd)}")
    subprocess.run(cmd, check=True)
