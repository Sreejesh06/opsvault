"""OpsVault: Embedded SRE incident causal graph and living Markdown runbook vault."""

from opsvault.db import OpsGraphDB, QueryExecutionResult, ReadOnlyBoundaryError

__all__ = ["OpsGraphDB", "QueryExecutionResult", "ReadOnlyBoundaryError"]
__version__ = "0.1.0"
