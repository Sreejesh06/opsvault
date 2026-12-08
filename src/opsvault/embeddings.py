"""Deterministic offline 64-dim SRE embedding engine and optional LLM postmortem synthesizer."""

from __future__ import annotations

import json
import math
import os
import re
import urllib.error
import urllib.request

EMBEDDING_DIM = 64

# 24 orthogonal operational domain axes so runbooks and alert symptoms align
# cleanly without requiring any external API keys or heavyweight ML runtimes.
_DOMAIN_AXES: tuple[tuple[str, ...], ...] = (
    ("postgres", "pg_stat_activity", "pgbouncer", "connection", "pool", "max_connections", "idle", "sql", "knex", "prisma"),
    ("redis", "valkey", "eviction", "oom", "maxmemory", "cache", "session", "ttl", "resp"),
    ("tls", "mtls", "certificate", "x509", "ssl", "handshake", "expired", "ca", "pkcs"),
    ("jwt", "jwks", "auth", "token", "signature", "oauth", "oidc", "keyset", "401", "unauthorized"),
    ("kafka", "consumer", "lag", "partition", "rebalance", "offset", "broker", "dlq", "topic"),
    ("envoy", "gateway", "upstream", "502", "503", "504", "circuit", "ingress", "proxy", "timeout"),
    ("oomkilled", "memory", "heap", "cgroup", "gc", "rss", "leak", "swap", "137"),
    ("dns", "coredns", "nxdomain", "servfail", "lookup", "resolv", "conntrack"),
    ("payment", "stripe", "psp", "idempotency", "charge", "settlement", "ledger", "double"),
    ("webhook", "retry", "backoff", "delivery", "hmac", "callback", "429"),
    ("disk", "wal", "iops", "filesystem", "nvme", "enospc", "checkpoint", "fsync"),
    ("cpu", "throttle", "thread", "eventloop", "uv_threadpool", "saturation", "load"),
    ("ratelimit", "throttle", "429", "quota", "burst", "bucket", "token_bucket"),
    ("migration", "alter", "lock", "deadlock", "exclusive", "schema", "flyway", "alembic"),
    ("grpc", "protobuf", "deadline", "unavailable", "http2", "stream", "rst_stream"),
    ("search", "elasticsearch", "opensearch", "index", "shard", "mapping", "bulk"),
    ("cdn", "purge", "stale", "edge", "cache_control", "invalidation"),
    ("metrics", "prometheus", "otel", "collector", "scrape", "cardinality", "span"),
    ("feature", "flag", "rollout", "config", "override", "targeting"),
    ("inventory", "reservation", "oversell", "stock", "warehouse", "allocator"),
    ("fraud", "scoring", "model", "inference", "latency", "feature_store"),
    ("outbox", "relay", "cdc", "debezium", "replication", "slot"),
    ("email", "ses", "smtp", "bounce", "notification", "apns", "push"),
    ("rollback", "deploy", "canary", "helm", "kubectl", "rollout", "image"),
)

_TOKEN_RE = re.compile(r"[a-z0-9_]+")


def _tokenize(text: str) -> list[str]:
    return _TOKEN_RE.findall(text.lower())


def fnv1a_32(text: str) -> int:
    """Compute unsigned 32-bit FNV-1a hash matching web/src/lib/embeddings.ts."""
    h = 0x811C9DC5
    for byte in text.encode("utf-8"):
        h ^= byte
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def embed_text(text: str) -> list[float]:
    """Compute a deterministic, L2-normalized 64-dim SRE embedding vector."""
    vec = [0.0] * EMBEDDING_DIM
    tokens = _tokenize(text)
    if not tokens:
        vec[0] = 1.0
        return vec

    # 1. Domain axes (dims 0..23) weighted strongly for operational semantics
    for idx, keywords in enumerate(_DOMAIN_AXES):
        hits = sum(
            1
            for tok in tokens
            if tok in keywords or any(k in tok for k in keywords if len(k) >= 4)
        )
        if hits:
            vec[idx] += 2.2 * math.log1p(hits)

    # 2. Signed 32-bit FNV-1a feature-hashing over unigrams & bigrams into dims 24..63
    hash_span = EMBEDDING_DIM - len(_DOMAIN_AXES)
    features = list(tokens) + [f"{tokens[i]}_{tokens[i + 1]}" for i in range(len(tokens) - 1)]
    for feat in features:
        h = fnv1a_32(feat)
        bucket = len(_DOMAIN_AXES) + (h % hash_span)
        sign = 1.0 if ((h >> 8) & 1) == 0 else -1.0
        if "_" in feat:
            weight = 0.65
        elif len(feat) > 5:
            weight = 1.035
        else:
            weight = 0.9
        vec[bucket] += sign * weight

    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [round(x / norm, 6) for x in vec]


def cosine_similarity(a: list[float], b: list[float]) -> float:
    """Exact cosine similarity helper for offline verification."""
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)


def synthesize_postmortem_note(
    incident_id: str,
    root_service: str,
    commit_sha: str,
    summary: str,
    runbook_name: str,
    explained_services: list[str],
) -> tuple[str, str]:
    """Generate a blameless Markdown postmortem note.

    Uses GEMINI_API_KEY or OPENAI_API_KEY if configured; otherwise returns a
    deterministic structured template with zero external API calls.
    """
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    openai_key = os.getenv("OPENAI_API_KEY", "").strip()

    prompt = (
        f"Write a concise blameless SRE postmortem (under 140 words) for incident {incident_id}.\n"
        f"Root service: {root_service}\nCulprit commit: {commit_sha}\n"
        f"Impacted downstream services: {', '.join(explained_services)}\n"
        f"Verified runbook used: {runbook_name}\nContext: {summary}\n"
        "Include sections: ## Root Cause, ## Blast Radius, ## Prevention."
    )

    if gemini_key:
        model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gemini_key}"
        body = json.dumps({"contents": [{"parts": [{"text": prompt}]}]}).encode("utf-8")
        req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
                if text:
                    return text, f"gemini:{model}"
        except (urllib.error.URLError, KeyError, IndexError, TimeoutError):
            pass

    if openai_key:
        model = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini"
        url = "https://api.openai.com/v1/chat/completions"
        body = json.dumps({
            "model": model,
            "messages": [{"role": "user", "content": prompt}],
            "max_tokens": 240,
        }).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=body,
            headers={"Content-Type": "application/json", "Authorization": f"Bearer {openai_key}"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                text = data["choices"][0]["message"]["content"].strip()
                if text:
                    return text, f"openai:{model}"
        except (urllib.error.URLError, KeyError, IndexError, TimeoutError):
            pass

    affected = ", ".join(explained_services) if explained_services else root_service
    deterministic_md = (
        f"## Root Cause\n"
        f"Commit `{commit_sha}` deployed to `{root_service}` triggered cascading failures: {summary}\n\n"
        f"## Blast Radius\n"
        f"Propagated across {len(explained_services) or 1} service(s): {affected}.\n\n"
        f"## Prevention\n"
        f"Resolved with verified runbook `{runbook_name}`. Run `opsvault audit-drift --ci` on PRs touching `{root_service}`."
    )
    return deterministic_md, "deterministic_template"
