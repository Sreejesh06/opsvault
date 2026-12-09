"""Relate 1.6.0 database wrapper with planner-classified safety gate and transactional rehearsal."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import relate


class ReadOnlyBoundaryError(PermissionError):
    """Raised when a statement classified by Relate's planner is not strictly read-only."""


@dataclass(slots=True)
class QueryExecutionResult:
    rows: list[dict[str, Any]]
    query_type: str
    elapsed_ms: float
    parse_ms: float
    plan_ms: float
    execute_ms: float
    bookmark: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "rows": self.rows,
            "query_type": self.query_type,
            "timings": {
                "elapsed_ms": round(self.elapsed_ms, 3),
                "parse_ms": round(self.parse_ms, 3),
                "plan_ms": round(self.plan_ms, 3),
                "execute_ms": round(self.execute_ms, 3),
            },
            "bookmark": self.bookmark,
        }


def _normalize_value(value: Any) -> Any:
    """Convert Relate native objects (Node, Relationship, Temporal, Vector) into JSON-safe Python."""
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, list):
        return [_normalize_value(v) for v in value]
    if isinstance(value, dict):
        return {str(k): _normalize_value(v) for k, v in value.items()}
    if hasattr(value, "labels") and hasattr(value, "items"):
        return {
            "element_id": getattr(value, "element_id", None),
            "labels": list(value.labels),
            "properties": {str(k): _normalize_value(v) for k, v in value.items()},
        }
    if hasattr(value, "type") and hasattr(value, "items"):
        return {
            "element_id": getattr(value, "element_id", None),
            "type": value.type,
            "properties": {str(k): _normalize_value(v) for k, v in value.items()},
        }
    if hasattr(value, "text"):
        return value.text
    if hasattr(value, "tolist"):
        return value.tolist()
    try:
        return list(value)
    except TypeError:
        return str(value)


class OpsGraphDB:
    """Single-process Relate connection with planner-level safety and explicit transaction rehearsal."""

    def __init__(self, database: str | Path = "data/opsvault.rl", read_only: bool = False):
        self.database = str(database)
        self.read_only = read_only
        self.conn = relate.connect(self.database, read_only=self.read_only)

    def close(self) -> None:
        if not self.conn.closed:
            self.conn.close()

    def __enter__(self) -> "OpsGraphDB":
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.close()

    def classify_query(self, cypher: str, params: dict[str, Any] | None = None) -> str:
        """Ask Relate's Cypher planner (ADR-0773) for query_type ('r', 'w', 'rw', 's') without executing."""
        summary = self.conn.classify(cypher, params or {})
        return summary.query_type

    def query_readonly(self, cypher: str, params: dict[str, Any] | None = None) -> QueryExecutionResult:
        """Execute a Cypher query only if Relate's planner classifies it as strictly read-only ('r')."""
        qtype = self.classify_query(cypher, params)
        if qtype != "r":
            raise ReadOnlyBoundaryError(
                f"Blocked non-read statement classified as query_type='{qtype}' by Relate planner."
            )
        return self.execute(cypher, params)

    def execute(self, cypher: str, params: dict[str, Any] | None = None) -> QueryExecutionResult:
        """Execute any Cypher statement when writes are explicitly authorized."""
        if self.read_only:
            qtype = self.classify_query(cypher, params)
            if qtype != "r":
                raise ReadOnlyBoundaryError(
                    f"Connection is read-only; blocked query_type='{qtype}'."
                )
        cursor = self.conn.execute(cypher, params or {})
        raw_rows = [dict(row) for row in cursor]
        rows = [{str(k): _normalize_value(v) for k, v in r.items()} for r in raw_rows]
        summary = cursor.consume()
        return QueryExecutionResult(
            rows=rows,
            query_type=summary.query_type,
            elapsed_ms=float(summary.elapsed_ms or 0.0),
            parse_ms=float(summary.parse_ms or 0.0),
            plan_ms=float(summary.plan_ms or 0.0),
            execute_ms=float(summary.execute_ms or 0.0),
            bookmark=summary.bookmark,
        )

    def rehearse_transaction(
        self,
        statements: list[tuple[str, dict[str, Any]]],
        verify_cypher: str,
        verify_params: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Run mutations inside an explicit transaction, inspect verification state, then roll back."""
        before = self.query_readonly(verify_cypher, verify_params).rows
        self.conn.autocommit = False
        try:
            for stmt, stmt_params in statements:
                self.conn.execute(stmt, stmt_params).consume()
            after_cursor = self.conn.execute(verify_cypher, verify_params or {})
            after = [
                {str(k): _normalize_value(v) for k, v in dict(r).items()}
                for r in after_cursor
            ]
            after_cursor.consume()
        finally:
            self.conn.rollback()
            self.conn.autocommit = True

        post_rollback = self.query_readonly(verify_cypher, verify_params).rows
        return {
            "committed": False,
            "rolled_back": True,
            "before": before,
            "during_transaction": after,
            "after_rollback": post_rollback,
        }

    def commit_transaction(
        self,
        statements: list[tuple[str, dict[str, Any]]],
        verify_cypher: str | None = None,
        verify_params: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Execute mutations atomically and return the Relate WAL commit bookmark."""
        if self.read_only:
            raise ReadOnlyBoundaryError("Cannot commit transactions on a read-only OpsGraphDB.")
        self.conn.autocommit = False
        try:
            for stmt, stmt_params in statements:
                self.conn.execute(stmt, stmt_params).consume()
            verified = None
            if verify_cypher:
                cur = self.conn.execute(verify_cypher, verify_params or {})
                verified = [
                    {str(k): _normalize_value(v) for k, v in dict(r).items()}
                    for r in cur
                ]
                cur.consume()
            bookmark = self.conn.commit()
        except Exception:
            self.conn.rollback()
            raise
        finally:
            self.conn.autocommit = True

        return {
            "committed": True,
            "bookmark": bookmark,
            "verified": verified,
        }
