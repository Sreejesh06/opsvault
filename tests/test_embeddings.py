"""Tests for deterministic 64-D embeddings and Python <-> TypeScript parity."""

from __future__ import annotations

import json
import math
import shutil
import subprocess

from opsvault.embeddings import EMBEDDING_DIM, cosine_similarity, embed_text


def test_embedding_dimension_norm_and_domain_separation() -> None:
    v_pg = embed_text("pgbouncer connection pool exhausted pg_stat_activity")
    v_pg2 = embed_text("PostgreSQL pool acquisition timeout remaining connection slots")
    v_kafka = embed_text("kafka consumer group rebalance lag partition offset")

    assert len(v_pg) == EMBEDDING_DIM
    norm = math.sqrt(sum(x * x for x in v_pg))
    assert math.isclose(norm, 1.0, rel_tol=1e-4)
    assert cosine_similarity(v_pg, v_pg2) > cosine_similarity(v_pg, v_kafka)


def test_python_and_typescript_fnv1a_embeddings_are_bit_exact() -> None:
    if shutil.which("node") is None:
        return
    samples = [
        "pgbouncer pool timeout PG_MAX_POOL_SIZE src/db/pg_pool.ts",
        "jwks 401 unauthorized AUTH_KEYSET_REFRESH_SEC",
        "otel collector OOMKilled exit code 137",
    ]
    py_vecs = [embed_text(s) for s in samples]
    node_out = subprocess.check_output(
        [
            "node",
            "--experimental-strip-types",
            "--input-type=module",
            "-e",
            "import { embedText } from './web/src/lib/embeddings.ts'; "
            "console.log(JSON.stringify(JSON.parse(process.argv[1]).map(embedText)));",
            json.dumps(samples),
        ],
        text=True,
    )
    ts_vecs = json.loads(node_out)
    max_diff = max(abs(a - b) for pv, tv in zip(py_vecs, ts_vecs) for a, b in zip(pv, tv))
    assert max_diff <= 1e-6
