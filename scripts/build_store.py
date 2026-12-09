"""Generate OpsVault's Markdown Vault (vault/), compile data/opsvault.rl, and build web WASM seed."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

import yaml

from opsvault.embeddings import EMBEDDING_DIM, embed_text

ROOT = Path(__file__).resolve().parent.parent
VAULT_DIR = ROOT / "vault"
DATA_DIR = ROOT / "data"
RL_PATH = DATA_DIR / "opsvault.rl"
WEB_SEED_PATH = ROOT / "web" / "public" / "opsvault-seed.json"
BENCH_CASES_PATH = DATA_DIR / "benchmark_cases.json"

# ---------------------------------------------------------------------------
# 36-service multi-tier platform topology (depths 1..5)
# ---------------------------------------------------------------------------
SERVICES: list[dict[str, Any]] = [
    # Tier 1: Edge & Ingress
    {"name": "edge-envoy", "tier": "edge", "owner": "platform-edge", "deps": ["web-storefront", "mobile-bff", "rate-limiter", "auth-token-signer"]},
    {"name": "cdn-purger", "tier": "edge", "owner": "platform-edge", "deps": ["catalog-service", "kafka-event-bus"]},
    {"name": "rate-limiter", "tier": "edge", "owner": "platform-edge", "deps": ["session-redis"]},
    # Tier 2: BFF & API Gateway
    {"name": "web-storefront", "tier": "bff", "owner": "experience", "deps": ["graphql-federator", "auth-token-signer", "feature-flag-svc"]},
    {"name": "mobile-bff", "tier": "bff", "owner": "experience", "deps": ["graphql-federator", "auth-token-signer", "push-apns-worker"]},
    {"name": "graphql-federator", "tier": "bff", "owner": "api-platform", "deps": ["checkout-orchestrator", "catalog-service", "cart-state-svc", "search-indexer"]},
    # Tier 3: Auth & Core Commerce
    {"name": "auth-token-signer", "tier": "security", "owner": "identity", "deps": ["jwks-rotator", "session-redis", "orders-postgres"]},
    {"name": "jwks-rotator", "tier": "security", "owner": "identity", "deps": ["session-redis"]},
    {"name": "feature-flag-svc", "tier": "platform", "owner": "platform-core", "deps": ["session-redis"]},
    {"name": "cart-state-svc", "tier": "commerce", "owner": "checkout", "deps": ["session-redis", "pricing-promotion-svc", "catalog-service"]},
    {"name": "catalog-service", "tier": "commerce", "owner": "catalog", "deps": ["pgbouncer-primary", "session-redis"]},
    {"name": "search-indexer", "tier": "commerce", "owner": "discovery", "deps": ["kafka-event-bus", "catalog-service"]},
    {"name": "pricing-promotion-svc", "tier": "commerce", "owner": "pricing", "deps": ["pgbouncer-primary", "feature-flag-svc"]},
    {"name": "tax-compliance-svc", "tier": "commerce", "owner": "fin-core", "deps": ["pgbouncer-primary", "otel-collector"]},
    {"name": "checkout-orchestrator", "tier": "commerce", "owner": "checkout", "deps": ["cart-state-svc", "payment-gateway", "inventory-allocator", "tax-compliance-svc", "fraud-feature-svc"]},
    {"name": "inventory-allocator", "tier": "commerce", "owner": "fulfillment", "deps": ["pgbouncer-primary", "warehouse-sync", "kafka-event-bus"]},
    {"name": "warehouse-sync", "tier": "commerce", "owner": "fulfillment", "deps": ["kafka-event-bus", "outbox-relay"]},
    # Tier 4: Payments, Risk & Async
    {"name": "fraud-feature-svc", "tier": "risk", "owner": "trust-safety", "deps": ["risk-ml-scorer", "session-redis"]},
    {"name": "risk-ml-scorer", "tier": "risk", "owner": "trust-safety", "deps": ["otel-collector"]},
    {"name": "payment-gateway", "tier": "payments", "owner": "payments", "deps": ["ledger-writer", "pgbouncer-primary", "outbox-relay", "webhook-dispatcher"]},
    {"name": "ledger-writer", "tier": "payments", "owner": "fin-core", "deps": ["pgbouncer-primary", "kafka-event-bus", "audit-trail-sink"]},
    {"name": "merchant-settlement", "tier": "payments", "owner": "fin-core", "deps": ["ledger-writer", "pgbouncer-primary", "billing-reconciler"]},
    {"name": "billing-reconciler", "tier": "payments", "owner": "fin-core", "deps": ["orders-postgres", "invoice-renderer"]},
    {"name": "invoice-renderer", "tier": "payments", "owner": "fin-core", "deps": ["notification-router"]},
    {"name": "outbox-relay", "tier": "async", "owner": "data-infra", "deps": ["orders-postgres", "kafka-event-bus"]},
    {"name": "webhook-dispatcher", "tier": "async", "owner": "integrations", "deps": ["kafka-event-bus", "session-redis"]},
    {"name": "notification-router", "tier": "async", "owner": "comms", "deps": ["email-ses-worker", "push-apns-worker", "kafka-event-bus"]},
    {"name": "email-ses-worker", "tier": "async", "owner": "comms", "deps": ["otel-collector"]},
    {"name": "push-apns-worker", "tier": "async", "owner": "comms", "deps": ["otel-collector"]},
    {"name": "audit-trail-sink", "tier": "security", "owner": "secops", "deps": ["kafka-event-bus"]},
    # Tier 5: Data, Messaging & Observability Foundations
    {"name": "pgbouncer-primary", "tier": "data", "owner": "db-sre", "deps": ["orders-postgres"]},
    {"name": "orders-postgres", "tier": "data", "owner": "db-sre", "deps": []},
    {"name": "session-redis", "tier": "data", "owner": "cache-sre", "deps": []},
    {"name": "kafka-event-bus", "tier": "data", "owner": "streaming-sre", "deps": []},
    {"name": "otel-collector", "tier": "observability", "owner": "observability", "deps": []},
    {"name": "metrics-aggregator", "tier": "observability", "owner": "observability", "deps": ["otel-collector"]},
]

# Base timestamp epoch (2026-12-08)
BASE_EPOCH = 1796740000


def _slug(val: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]+", "-", val).strip("-").lower()


def _write_md(folder: str, name: str, frontmatter: dict[str, Any], body: str) -> None:
    target_dir = VAULT_DIR / folder
    target_dir.mkdir(parents=True, exist_ok=True)
    yaml_str = yaml.safe_dump(frontmatter, sort_keys=False, allow_unicode=True).strip()
    content = f"---\n{yaml_str}\n---\n\n{body.strip()}\n"
    (target_dir / f"{name}.md").write_text(content, encoding="utf-8")


# ---------------------------------------------------------------------------
# CodePaths (80) & ConfigVars (60) + Breaking Renames (Drifted Traps)
# ---------------------------------------------------------------------------
DRIFT_SPECS: list[dict[str, Any]] = [
    {
        "runbook": "rb-pgbouncer-pool-saturation-legacy",
        "title": "PgBouncer Pool Exhaustion (Legacy Knex Config)",
        "service": "pgbouncer-primary",
        "old_var": "DB_POOL_MAX",
        "new_var": "PG_MAX_POOL_SIZE",
        "old_path": "src/pool/knex_client.ts",
        "new_path": "src/db/pg_pool.ts",
        "commit": "c8f41a2",
        "author": "m.chen",
        "msg": "refactor(db): migrate knex pool to native pg_pool and rename DB_POOL_MAX -> PG_MAX_POOL_SIZE",
        "keywords": "pgbouncer connection pool timeout remaining connection slots reserved max_connections pg_stat_activity",
    },
    {
        "runbook": "rb-postgres-wal-checkpoint-v1",
        "title": "PostgreSQL WAL Write Amplification & Fsync Stall (v1)",
        "service": "orders-postgres",
        "old_var": "PG_WAL_BUFFERS_MB",
        "new_var": "POSTGRES_WAL_SEGMENT_SIZE_MB",
        "old_path": "infra/pg/postgresql.legacy.conf",
        "new_path": "infra/pg/patroni-cluster.yaml",
        "commit": "c9a12b4",
        "author": "d.okafor",
        "msg": "ops(postgres): move from standalone postgresql.legacy.conf to Patroni cluster spec",
        "keywords": "postgres wal fsync checkpoint iops saturation slow disk write lock timeout",
    },
    {
        "runbook": "rb-redis-cluster-timeout-v1",
        "title": "Redis Session Cache Eviction & Timeout (Legacy Client)",
        "service": "session-redis",
        "old_var": "REDIS_CLUSTER_TIMEOUT_MS",
        "new_var": "VALKEY_SOCKET_TIMEOUT_MS",
        "old_path": "src/cache/redis_ioredis.ts",
        "new_path": "src/cache/valkey_glide.ts",
        "commit": "c7b30e1",
        "author": "r.iyer",
        "msg": "feat(cache): migrate ioredis to valkey-glide and rename REDIS_CLUSTER_TIMEOUT_MS",
        "keywords": "redis valkey eviction maxmemory timeout cache miss session lookup ttl",
    },
    {
        "runbook": "rb-jwks-rotation-cache-v1",
        "title": "JWKS Signing Key Rotation 401 Surge (Pre-v2 Keyset)",
        "service": "jwks-rotator",
        "old_var": "JWKS_CACHE_TTL",
        "new_var": "AUTH_KEYSET_REFRESH_SEC",
        "old_path": "src/auth/jwks_legacy_fetcher.go",
        "new_path": "src/auth/oidc_keyset_ring.go",
        "commit": "c6d91f0",
        "author": "a.kowalski",
        "msg": "sec(auth): replace single jwks_legacy_fetcher with multi-key oidc_keyset_ring",
        "keywords": "jwt jwks 401 unauthorized token signature rotation oidc keyset",
    },
    {
        "runbook": "rb-kafka-consumer-rebalance-v1",
        "title": "Kafka Consumer Group Rebalance Storm (Sarama v1)",
        "service": "kafka-event-bus",
        "old_var": "KAFKA_MAX_POLL_INTERVAL",
        "new_var": "CONSUMER_HEARTBEAT_DEADLINE_MS",
        "old_path": "src/stream/sarama_group.go",
        "new_path": "src/stream/franz_consumer.go",
        "commit": "c5e44c9",
        "author": "s.patel",
        "msg": "perf(kafka): swap sarama consumer for franz-go with cooperative sticky assignor",
        "keywords": "kafka consumer lag partition rebalance offset dlq broker timeout",
    },
    {
        "runbook": "rb-envoy-circuit-breaker-v1",
        "title": "Edge Envoy 503 Upstream Circuit Breaker Trip (Static Config)",
        "service": "edge-envoy",
        "old_var": "ENVOY_MAX_PENDING_REQ",
        "new_var": "EDGE_OUTLIER_MAX_EJECTION_PCT",
        "old_path": "deploy/envoy/envoy-static.yaml",
        "new_path": "deploy/envoy/xds-control-plane.yaml",
        "commit": "c4f18d2",
        "author": "l.silva",
        "msg": "infra(edge): migrate envoy-static.yaml to dynamic xDS control plane",
        "keywords": "envoy 502 503 504 upstream circuit breaker ingress gateway timeout",
    },
    {
        "runbook": "rb-payment-idempotency-lock-v1",
        "title": "Payment Gateway Double-Charge & Idempotency Lock Stall (Legacy)",
        "service": "payment-gateway",
        "old_var": "PSP_IDEMPOTENCY_TTL_HR",
        "new_var": "PAYMENT_LEDGER_LOCK_SEC",
        "old_path": "src/payments/stripe_v1_lock.ts",
        "new_path": "src/payments/outbox_fencing_lock.ts",
        "commit": "c3a77e8",
        "author": "k.tanaka",
        "msg": "fix(payments): enforce monotonic fencing tokens via outbox_fencing_lock.ts",
        "keywords": "payment psp idempotency duplicate charge settlement timeout lock",
    },
    {
        "runbook": "rb-outbox-debezium-slot-v1",
        "title": "Outbox Relay CDC Replication Slot Bloat (v1)",
        "service": "outbox-relay",
        "old_var": "DEBEZIUM_SLOT_MAX_MB",
        "new_var": "CDC_WAL_RETENTION_BYTES",
        "old_path": "config/debezium-v1.json",
        "new_path": "config/cdc-connector.toml",
        "commit": "c2b09a1",
        "author": "d.okafor",
        "msg": "chore(cdc): replace debezium-v1.json with Rust cdc-connector.toml",
        "keywords": "outbox cdc debezium replication slot wal disk bloat relay lag",
    },
    {
        "runbook": "rb-webhook-hmac-retry-v1",
        "title": "Webhook Dispatcher Retry Storm & Queue Saturation (v1)",
        "service": "webhook-dispatcher",
        "old_var": "WEBHOOK_RETRY_ATTEMPTS",
        "new_var": "DISPATCH_EXPONENTIAL_CAP_SEC",
        "old_path": "src/webhooks/bull_worker_v1.py",
        "new_path": "src/webhooks/token_bucket_relay.py",
        "commit": "c1d55b3",
        "author": "n.alvarez",
        "msg": "feat(webhooks): per-tenant token bucket isolation replacing bull_worker_v1",
        "keywords": "webhook retry storm 429 hmac callback backoff queue saturation",
    },
    {
        "runbook": "rb-checkout-threadpool-v1",
        "title": "Checkout Orchestrator Event-Loop / Threadpool Starvation (v1)",
        "service": "checkout-orchestrator",
        "old_var": "UV_THREADPOOL_SIZE",
        "new_var": "CHECKOUT_WORKER_CONCURRENCY",
        "old_path": "src/checkout/legacy_sync_pipeline.ts",
        "new_path": "src/checkout/dag_orchestrator.ts",
        "commit": "c0e63f7",
        "author": "m.chen",
        "msg": "perf(checkout): rewrite sync pipeline into bounded DAG orchestrator",
        "keywords": "checkout cpu threadpool eventloop starvation latency spike timeout",
    },
    {
        "runbook": "rb-inventory-oversell-lock-v1",
        "title": "Inventory Allocator Row-Lock Contention & Oversell Guard (v1)",
        "service": "inventory-allocator",
        "old_var": "INVENTORY_LOCK_WAIT_MS",
        "new_var": "RESERVATION_LEASE_TTL_MS",
        "old_path": "src/inventory/pessimistic_lock.sql",
        "new_path": "src/inventory/skip_locked_lease.sql",
        "commit": "cb921c4",
        "author": "r.iyer",
        "msg": "perf(inventory): switch pessimistic row locks to SKIP LOCKED leases",
        "keywords": "inventory reservation deadlock lock contention oversell warehouse",
    },
    {
        "runbook": "rb-fraud-grpc-deadline-v1",
        "title": "Fraud Feature Service gRPC Deadline Exceeded (v1)",
        "service": "fraud-feature-svc",
        "old_var": "GRPC_MAX_RECV_MB",
        "new_var": "RISK_INFERENCE_BUDGET_MS",
        "old_path": "src/risk/grpc_pool_v1.py",
        "new_path": "src/risk/hedged_grpc_client.py",
        "commit": "ca834d6",
        "author": "j.park",
        "msg": "feat(risk): add hedged gRPC client with strict inference deadline budget",
        "keywords": "fraud scoring grpc deadline unavailable rst_stream latency",
    },
    {
        "runbook": "rb-auth-mtls-cert-v1",
        "title": "Internal mTLS Handshake & Expired Sidecar Cert (Legacy CA)",
        "service": "auth-token-signer",
        "old_var": "INTERNAL_CA_BUNDLE_PATH",
        "new_var": "SPIFFE_WORKLOAD_SOCKET",
        "old_path": "certs/static-ca-bundle.pem",
        "new_path": "deploy/spiffe/spire-agent.conf",
        "commit": "cd412a9",
        "author": "a.kowalski",
        "msg": "sec(mtls): migrate static CA bundle to SPIFFE/SPIRE short-lived SVIDs",
        "keywords": "tls mtls certificate x509 handshake expired ssl ca failure",
    },
    {
        "runbook": "rb-ledger-migration-lock-v1",
        "title": "Ledger Writer DDL Migration AccessExclusiveLock Hang",
        "service": "ledger-writer",
        "old_var": "PRISMA_MIGRATE_TIMEOUT",
        "new_var": "SAFE_DDL_LOCK_TIMEOUT_MS",
        "old_path": "migrations/raw_alter_ledger.sql",
        "new_path": "migrations/expand_contract_runner.py",
        "commit": "ce509f1",
        "author": "k.tanaka",
        "msg": "ops(ledger): enforce expand-contract runner with 2s lock_timeout",
        "keywords": "migration alter table lock deadlock exclusive schema ledger",
    },
    {
        "runbook": "rb-otel-oom-cardinality-v1",
        "title": "OTel Collector OOMKilled (High-Cardinality Tag Explosion v1)",
        "service": "otel-collector",
        "old_var": "OTEL_MEM_LIMIT_MIB",
        "new_var": "COLLECTOR_BALLAST_MIB",
        "old_path": "deploy/otel/collector-v1.yaml",
        "new_path": "deploy/otel/tail-sampling-pipeline.yaml",
        "commit": "cf118b2",
        "author": "l.silva",
        "msg": "fix(otel): move to tail-sampling pipeline with attribute drop processor",
        "keywords": "otel collector oomkilled memory 137 cardinality metrics span",
    },
    {
        "runbook": "rb-rate-limiter-burst-v1",
        "title": "API Rate Limiter Redis Lua Burst Rejections (v1)",
        "service": "rate-limiter",
        "old_var": "RATE_LIMIT_BURST_CAP",
        "new_var": "EDGE_TOKEN_BUCKET_RATE",
        "old_path": "src/edge/fixed_window.lua",
        "new_path": "src/edge/sliding_gcra.lua",
        "commit": "c9910e3",
        "author": "s.patel",
        "msg": "feat(edge): replace fixed-window limiter with GCRA leaky bucket",
        "keywords": "rate limit 429 burst quota token bucket lua redis",
    },
]

# 10 Multi-Service Alert Storms (downstream symptom services -> upstream root commit)
ALERT_STORMS: list[dict[str, Any]] = [
    {
        "window_id": "storm-01",
        "title": "Checkout & Payments Collapse via PgBouncer Pool Exhaustion",
        "root_service": "pgbouncer-primary",
        "root_commit": "c112a90",
        "commit_author": "d.okafor",
        "commit_msg": "deploy(pgbouncer): bump default_pool_size=240 exceeding orders-postgres max_connections=200",
        "breaking_var": "PG_MAX_POOL_SIZE",
        "verified_runbook": "rb-pgbouncer-pool-saturation-v2",
        "trap_drifted": "rb-pgbouncer-pool-saturation-legacy",
        "alerts": [
            ("checkout-orchestrator", "HTTP 504 gateway timeout finalizing checkout order; pool acquire > 5000ms", 142, "critical"),
            ("payment-gateway", "Timeout acquiring PostgreSQL transaction connection during capture", 98, "critical"),
            ("ledger-writer", "FATAL: remaining connection slots are reserved for superuser", 64, "critical"),
            ("catalog-service", "SQL read replica fallback saturated; p99 latency 4800ms", 51, "high"),
            ("graphql-federator", "Subgraph checkout + catalog partial failures > 35%", 47, "high"),
            ("web-storefront", "502 Bad Gateway burst on /api/checkout", 210, "critical"),
            ("pgbouncer-primary", "cl_waiting queue depth > 450 on primary pool", 29, "critical"),
        ],
    },
    {
        "window_id": "storm-02",
        "title": "Global 401 Auth Failure from Stale JWKS Keyset Cache",
        "root_service": "jwks-rotator",
        "root_commit": "c223b81",
        "commit_author": "a.kowalski",
        "commit_msg": "chore(auth): lower AUTH_KEYSET_REFRESH_SEC=5 causing keyset eviction race",
        "breaking_var": "AUTH_KEYSET_REFRESH_SEC",
        "verified_runbook": "rb-jwks-rotation-cache-v2",
        "trap_drifted": "rb-jwks-rotation-cache-v1",
        "alerts": [
            ("edge-envoy", "401 Unauthorized spike across external API routes (38% error rate)", 315, "critical"),
            ("web-storefront", "User session validation failing with invalid kid signature", 188, "critical"),
            ("mobile-bff", "OIDC bearer verification rejected for active mobile tokens", 124, "critical"),
            ("auth-token-signer", "Keyset ring mismatch during active signing rotation", 44, "critical"),
            ("jwks-rotator", "Premature previous-kid purge in oidc_keyset_ring.go", 19, "high"),
        ],
    },
    {
        "window_id": "storm-03",
        "title": "Valkey/Session-Redis Memory Eviction Cascading Across Cart & Rate Limiter",
        "root_service": "session-redis",
        "root_commit": "c334c72",
        "commit_author": "r.iyer",
        "commit_msg": "feat(cache): disable volatile-lru eviction policy and raise session TTL to 30d",
        "breaking_var": "VALKEY_SOCKET_TIMEOUT_MS",
        "verified_runbook": "rb-redis-cluster-timeout-v2",
        "trap_drifted": "rb-redis-cluster-timeout-v1",
        "alerts": [
            ("rate-limiter", "GCRA sliding window Lua script failing: OOM command not allowed", 240, "critical"),
            ("cart-state-svc", "Cart state hydration timeout > 2500ms from Valkey cluster", 165, "critical"),
            ("feature-flag-svc", "Flag evaluation fallback to cold defaults due to cache socket timeout", 83, "high"),
            ("webhook-dispatcher", "Idempotency dedup cache lookup failure on retry worker", 59, "high"),
            ("checkout-orchestrator", "Elevated cart fetch latency blocking checkout confirm", 112, "critical"),
            ("session-redis", "used_memory_rss reached 99.4% of maxmemory; evicted_keys surge", 34, "critical"),
        ],
    },
    {
        "window_id": "storm-04",
        "title": "Kafka Cooperative Rebalance Loop Stalling Fulfillment & Audit",
        "root_service": "kafka-event-bus",
        "root_commit": "c445d63",
        "commit_author": "s.patel",
        "commit_msg": "tune(kafka): lower CONSUMER_HEARTBEAT_DEADLINE_MS=1500 under GC pause load",
        "breaking_var": "CONSUMER_HEARTBEAT_DEADLINE_MS",
        "verified_runbook": "rb-kafka-consumer-rebalance-v2",
        "trap_drifted": "rb-kafka-consumer-rebalance-v1",
        "alerts": [
            ("search-indexer", "Product index lag > 180,000 messages; rebalance every 8s", 92, "high"),
            ("warehouse-sync", "Fulfillment dispatch events stalled in consumer rebalance", 77, "critical"),
            ("notification-router", "Order confirmation emails delayed > 12m (offset commit failed)", 108, "high"),
            ("audit-trail-sink", "Immutable financial audit stream consumer lag breach SLA", 45, "critical"),
            ("outbox-relay", "Kafka produce ack timeout on orders.events partition 4", 63, "critical"),
            ("kafka-event-bus", "Under-replicated partitions + group coordinator rebalance loop", 38, "critical"),
        ],
    },
    {
        "window_id": "storm-05",
        "title": "Orders-Postgres WAL Fsync & Checkpoint Stall Degrading Entire Ledger",
        "root_service": "orders-postgres",
        "root_commit": "c556e54",
        "commit_author": "d.okafor",
        "commit_msg": "ops(postgres): reduce max_wal_size=1GB on high-throughput settlement window",
        "breaking_var": "POSTGRES_WAL_SEGMENT_SIZE_MB",
        "verified_runbook": "rb-postgres-wal-checkpoint-v2",
        "trap_drifted": "rb-postgres-wal-checkpoint-v1",
        "alerts": [
            ("billing-reconciler", "Settlement batch query stalled on WALWriteLock wait event", 67, "critical"),
            ("merchant-settlement", "Payout batch SLA breached due to ledger commit stall", 54, "critical"),
            ("outbox-relay", "CDC WAL reader blocked behind checkpoint sync barrier", 81, "high"),
            ("pgbouncer-primary", "Server response time p99 > 6200ms on orders-postgres", 119, "critical"),
            ("orders-postgres", "Forced checkpoints every 18s; NVMe await > 140ms", 26, "critical"),
        ],
    },
    {
        "window_id": "storm-06",
        "title": "Edge Envoy xDS Outlier Ejection Cascading False 503s",
        "root_service": "edge-envoy",
        "root_commit": "c667f45",
        "commit_author": "l.silva",
        "commit_msg": "infra(edge): set EDGE_OUTLIER_MAX_EJECTION_PCT=90 with consecutive_5xx=1",
        "breaking_var": "EDGE_OUTLIER_MAX_EJECTION_PCT",
        "verified_runbook": "rb-envoy-circuit-breaker-v2",
        "trap_drifted": "rb-envoy-circuit-breaker-v1",
        "alerts": [
            ("edge-envoy", "upstream_rq_pending_overflow and 90% host ejection across ingress", 412, "critical"),
            ("web-storefront", "Synthetic external probe 503 no healthy upstream", 155, "critical"),
            ("mobile-bff", "Edge ingress dropping 62% of mobile API requests with UH flag", 134, "critical"),
            ("graphql-federator", "Ingress traffic drop 58% despite healthy backend pods", 22, "high"),
        ],
    },
    {
        "window_id": "storm-07",
        "title": "Outbox CDC Connector Slot Retention Exhaustion",
        "root_service": "outbox-relay",
        "root_commit": "c778a36",
        "commit_author": "d.okafor",
        "commit_msg": "chore(cdc): disable heartbeat table flush on cdc-connector.toml",
        "breaking_var": "CDC_WAL_RETENTION_BYTES",
        "verified_runbook": "rb-outbox-debezium-slot-v2",
        "trap_drifted": "rb-outbox-debezium-slot-v1",
        "alerts": [
            ("payment-gateway", "Payment event publish confirmation lagged > 45s", 74, "high"),
            ("warehouse-sync", "Missing order-paid events for warehouse pick wave", 61, "high"),
            ("outbox-relay", "Replication slot opsvault_cdc lagging 42 GB behind WAL head", 37, "critical"),
            ("orders-postgres", "pg_wal disk utilization 91% approaching ENOSPC threshold", 24, "critical"),
        ],
    },
    {
        "window_id": "storm-08",
        "title": "Risk ML Scorer Latency Spike Breaking Hedged Fraud Checks",
        "root_service": "risk-ml-scorer",
        "root_commit": "c889b27",
        "commit_author": "j.park",
        "commit_msg": "ml(risk): deploy unquantized FP32 ONNX ensemble exceeding CPU cgroup quota",
        "breaking_var": "RISK_INFERENCE_BUDGET_MS",
        "verified_runbook": "rb-risk-scorer-cpu-throttle-v2",
        "trap_drifted": "rb-fraud-grpc-deadline-v1",
        "alerts": [
            ("checkout-orchestrator", "Checkout authorization timeout waiting on fraud risk verdict", 173, "critical"),
            ("fraud-feature-svc", "gRPC DEADLINE_EXCEEDED calling risk-ml-scorer (> 180ms)", 138, "critical"),
            ("graphql-federator", "placeOrder mutation error rate 27% from risk timeout", 95, "high"),
            ("risk-ml-scorer", "CPU CFS throttling 78% on inference worker pods", 41, "critical"),
        ],
    },
    {
        "window_id": "storm-09",
        "title": "OTel Collector Tail-Sampling OOM Blinding Observability Pipeline",
        "root_service": "otel-collector",
        "root_commit": "c990c18",
        "commit_author": "l.silva",
        "commit_msg": "obs(otel): add user_agent and request_id labels to spanmetrics connector",
        "breaking_var": "COLLECTOR_BALLAST_MIB",
        "verified_runbook": "rb-otel-oom-cardinality-v2",
        "trap_drifted": "rb-otel-oom-cardinality-v1",
        "alerts": [
            ("tax-compliance-svc", "OTLP trace export queue full; dropping compliance audit spans", 52, "high"),
            ("email-ses-worker", "Span export connection refused on otel-collector:4317", 48, "medium"),
            ("push-apns-worker", "Telemetry exporter backoff saturated worker memory", 39, "medium"),
            ("metrics-aggregator", "Prometheus scrape series cardinality jumped 14x", 61, "high"),
            ("otel-collector", "Pod CrashLoopBackOff exit code 137 (OOMKilled)", 31, "critical"),
        ],
    },
    {
        "window_id": "storm-10",
        "title": "Ledger Writer Migration Lock Blocking Settlement & Payments",
        "root_service": "ledger-writer",
        "root_commit": "ca01d09",
        "commit_author": "k.tanaka",
        "commit_msg": "db(ledger): run backfill ALTER TABLE ADD COLUMN DEFAULT without lock_timeout",
        "breaking_var": "SAFE_DDL_LOCK_TIMEOUT_MS",
        "verified_runbook": "rb-ledger-migration-lock-v2",
        "trap_drifted": "rb-ledger-migration-lock-v1",
        "alerts": [
            ("merchant-settlement", "Ledger posting blocked waiting on AccessExclusiveLock", 88, "critical"),
            ("payment-gateway", "Double-entry commit queue backing up > 9000ms", 129, "critical"),
            ("checkout-orchestrator", "Order payment capture hanging on ledger journal lock", 154, "critical"),
            ("ledger-writer", "Blocked queries waiting behind PID 4812 ALTER TABLE", 27, "critical"),
        ],
    },
]


def _build_ontology_yaml() -> dict[str, Any]:
    """Build ADR-0649 ontology.yaml matching Relate Ontology Graph Spec 1.1.0."""
    return {
        "schema": "https://neo4j.com/docs/ontology-graph-spec/1.1.0/schema.json",
        "id": "opsvault-sre-graph",
        "version": "1",
        "nodes": {
            "Service": {
                "label": "Service",
                "properties": {
                    "name": {"type": "STRING", "key": True},
                    "tier": {"type": "STRING"},
                    "owner": {"type": "STRING"},
                    "body": {"type": "STRING"},
                },
                "extensions": {
                    "indexes": {
                        "service_tier": {"type": "RANGE", "labels": ["Service"], "properties": ["tier"]},
                    }
                },
            },
            "Runbook": {
                "label": "Runbook",
                "properties": {
                    "name": {"type": "STRING", "key": True},
                    "title": {"type": "STRING"},
                    "drift_status": {"type": "STRING"},
                    "severity": {"type": "STRING"},
                    "last_verified_epoch": {"type": "INTEGER"},
                    "body": {"type": "STRING"},
                },
                "extensions": {
                    "indexes": {
                        "runbook_drift": {"type": "RANGE", "labels": ["Runbook"], "properties": ["drift_status"]},
                        "runbook_fts": {"type": "FULLTEXT", "labels": ["Runbook"], "properties": ["body"]},
                    }
                },
            },
            "CodePath": {
                "label": "CodePath",
                "properties": {
                    "name": {"type": "STRING", "key": True},
                    "path": {"type": "STRING"},
                    "exists_at_head": {"type": "BOOLEAN"},
                    "replaced_by": {"type": "STRING"},
                    "body": {"type": "STRING"},
                },
            },
            "ConfigVar": {
                "label": "ConfigVar",
                "properties": {
                    "name": {"type": "STRING", "key": True},
                    "active_at_head": {"type": "BOOLEAN"},
                    "breaking": {"type": "BOOLEAN"},
                    "replaced_by": {"type": "STRING"},
                    "body": {"type": "STRING"},
                },
            },
            "Commit": {
                "label": "Commit",
                "properties": {
                    "name": {"type": "STRING", "key": True},
                    "sha": {"type": "STRING"},
                    "author": {"type": "STRING"},
                    "epoch": {"type": "INTEGER"},
                    "message": {"type": "STRING"},
                    "body": {"type": "STRING"},
                },
            },
            "Incident": {
                "label": "Incident",
                "properties": {
                    "name": {"type": "STRING", "key": True},
                    "title": {"type": "STRING"},
                    "severity": {"type": "STRING"},
                    "mttr_minutes": {"type": "INTEGER"},
                    "epoch": {"type": "INTEGER"},
                    "body": {"type": "STRING"},
                },
            },
            "Alert": {
                "label": "Alert",
                "properties": {
                    "name": {"type": "STRING", "key": True},
                    "window_id": {"type": "STRING"},
                    "fingerprint": {"type": "STRING"},
                    "symptom": {"type": "STRING"},
                    "severity": {"type": "STRING"},
                    "source": {"type": "STRING"},
                    "occurrence_count": {"type": "INTEGER"},
                    "epoch": {"type": "INTEGER"},
                    "body": {"type": "STRING"},
                },
            },
        },
        "relationships": {
            "DEPENDS_ON": {"type": "DEPENDS_ON", "from": {"node": "Service"}, "to": {"node": "Service"}},
            "GUARDS": {"type": "GUARDS", "from": {"node": "Runbook"}, "to": {"node": "Service"}},
            "REFERENCES_PATH": {"type": "REFERENCES_PATH", "from": {"node": "Runbook"}, "to": {"node": "CodePath"}},
            "REFERENCES_VAR": {"type": "REFERENCES_VAR", "from": {"node": "Runbook"}, "to": {"node": "ConfigVar"}},
            "DEPLOYED_TO": {"type": "DEPLOYED_TO", "from": {"node": "Commit"}, "to": {"node": "Service"}},
            "TOUCHED_PATH": {"type": "TOUCHED_PATH", "from": {"node": "Commit"}, "to": {"node": "CodePath"}},
            "CHANGED_VAR": {"type": "CHANGED_VAR", "from": {"node": "Commit"}, "to": {"node": "ConfigVar"}},
            "CAUSED_BY": {"type": "CAUSED_BY", "from": {"node": "Incident"}, "to": {"node": "Commit"}},
            "RESOLVED_WITH": {"type": "RESOLVED_WITH", "from": {"node": "Incident"}, "to": {"node": "Runbook"}},
            "IMPACTED_SERVICE": {"type": "IMPACTED_SERVICE", "from": {"node": "Incident"}, "to": {"node": "Service"}},
            "FIRED_ON": {"type": "FIRED_ON", "from": {"node": "Alert"}, "to": {"node": "Service"}},
        },
    }


def _render_rich_runbook_body(
    title: str,
    service: str,
    keywords: str,
    cfg_var: str,
    code_path: str,
    status: str,
) -> str:
    """Render an authentic 35+ line SRE Markdown runbook with diagnostic commands and rollback steps."""
    cmd_hint = (
        "psql \"$DATABASE_URL\" -c \"SELECT state, wait_event_type, count(*) FROM pg_stat_activity GROUP BY 1,2 ORDER BY 3 DESC;\""
        if any(k in service for k in ("pg", "postgres", "ledger", "billing"))
        else "redis-cli -h \"$VALKEY_HOST\" INFO memory | grep -E 'used_memory_rss|evicted_keys|maxmemory'"
        if "redis" in service
        else "kafka-consumer-groups.sh --bootstrap-server \"$KAFKA_BROKERS\" --describe --all-groups | head -n 30"
        if any(k in service for k in ("kafka", "outbox", "warehouse"))
        else f"kubectl -n prod logs deploy/{service} --since=15m | tail -n 80"
    )
    status_note = (
        "WARNING: Legacy pre-refactor procedure retained for lineage audit."
        if status == "DRIFTED"
        else "Verified against current HEAD deployment manifests and active config schema."
    )
    return (
        f"# {title}\n\n"
        f"> **Service:** `{service}` · **SLO Tier:** `Tier-1 (<250ms p99)` · **Audit:** {status_note}\n\n"
        f"## Trigger Symptoms\n"
        f"- Alerts firing on `{service}` or downstream callers: `{keywords}`.\n"
        f"- Elevated error budget burn (`> 2% / 5m`) correlated with recent deploy or config change.\n\n"
        f"## Diagnostic Verification\n"
        f"1. **[READ_ONLY]** Verify active `{cfg_var}` binding and inspect `{code_path}` at current `HEAD`:\n"
        f"   ```bash\n"
        f"   kubectl -n prod get deploy/{service} -o jsonpath='{{.spec.template.spec.containers[0].env}}'\n"
        f"   ```\n"
        f"2. **[READ_ONLY]** Capture live subsystem state before any restart or pool adjustment:\n"
        f"   ```bash\n"
        f"   {cmd_hint}\n"
        f"   ```\n"
        f"3. **[READ_ONLY]** Confirm upstream dependency saturation vs. local pod CPU/memory cgroup throttling:\n"
        f"   ```bash\n"
        f"   kubectl -n prod top pods -l app={service}\n"
        f"   ```\n\n"
        f"## Mitigation & Rollback\n"
        f"1. **[ROLLBACK]** If a deploy landed within the past 30 minutes, immediately undo the rollout:\n"
        f"   ```bash\n"
        f"   kubectl -n prod rollout undo deployment/{service}\n"
        f"   kubectl -n prod rollout status deployment/{service} --timeout=90s\n"
        f"   ```\n"
        f"2. **[CAUTIOUS_MUTATION]** Tune `{cfg_var}` safely within downstream capacity ceilings and drain unhealthy pods.\n\n"
        f"## Post-Incident Verification\n"
        f"- Confirm downstream 5xx rate returns below `0.1%` for 5 consecutive minutes.\n"
        f"- Run `opsvault audit-drift --service {service}` before closing the incident ticket.\n"
    )


def _generate_vault_and_metadata() -> dict[str, Any]:
    if VAULT_DIR.exists():
        shutil.rmtree(VAULT_DIR)
    VAULT_DIR.mkdir(parents=True, exist_ok=True)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    WEB_SEED_PATH.parent.mkdir(parents=True, exist_ok=True)

    # 1. Write ontology.yaml
    (VAULT_DIR / "ontology.yaml").write_text(
        yaml.safe_dump(_build_ontology_yaml(), sort_keys=False),
        encoding="utf-8",
    )

    # 2. Services (36)
    for svc in SERVICES:
        fm: dict[str, Any] = {
            "type": "Service",
            "name": svc["name"],
            "tier": svc["tier"],
            "owner": svc["owner"],
        }
        if svc["deps"]:
            fm["DEPENDS_ON"] = [f"[[Service/{d}]]" for d in svc["deps"]]
        _write_md(
            "Service",
            svc["name"],
            fm,
            f"# Service: `{svc['name']}`\n\nTier: `{svc['tier']}` · Owner team: `{svc['owner']}`.",
        )

    # 3. CodePaths + ConfigVars + Commits from DRIFT_SPECS + additional routine commits
    drift_epoch_start = BASE_EPOCH - 12000
    all_commits: list[dict[str, Any]] = []
    seen_vars: set[str] = set()
    seen_paths: set[str] = set()

    for idx, spec in enumerate(DRIFT_SPECS):
        commit_epoch = drift_epoch_start + idx * 400
        old_p_id = f"cp-{_slug(spec['old_path'])}"
        new_p_id = f"cp-{_slug(spec['new_path'])}"

        if old_p_id not in seen_paths:
            seen_paths.add(old_p_id)
            _write_md(
                "CodePath",
                old_p_id,
                {
                    "type": "CodePath",
                    "name": old_p_id,
                    "path": spec["old_path"],
                    "exists_at_head": False,
                    "replaced_by": spec["new_path"],
                },
                f"Legacy path `{spec['old_path']}` removed in commit `{spec['commit']}`; replaced by `{spec['new_path']}`.",
            )
        if new_p_id not in seen_paths:
            seen_paths.add(new_p_id)
            _write_md(
                "CodePath",
                new_p_id,
                {
                    "type": "CodePath",
                    "name": new_p_id,
                    "path": spec["new_path"],
                    "exists_at_head": True,
                    "replaced_by": "",
                },
                f"Active implementation path `{spec['new_path']}` on `{spec['service']}`.",
            )

        if spec["old_var"] not in seen_vars:
            seen_vars.add(spec["old_var"])
            _write_md(
                "ConfigVar",
                spec["old_var"],
                {
                    "type": "ConfigVar",
                    "name": spec["old_var"],
                    "active_at_head": False,
                    "breaking": True,
                    "replaced_by": spec["new_var"],
                },
                f"Deprecated config key `{spec['old_var']}`; replaced by `{spec['new_var']}`.",
            )
        if spec["new_var"] not in seen_vars:
            seen_vars.add(spec["new_var"])
            _write_md(
                "ConfigVar",
                spec["new_var"],
                {
                    "type": "ConfigVar",
                    "name": spec["new_var"],
                    "active_at_head": True,
                    "breaking": False,
                    "replaced_by": "",
                },
                f"Active configuration variable `{spec['new_var']}` for `{spec['service']}`.",
            )

        # Breaking refactor commit
        all_commits.append({
            "sha": spec["commit"],
            "author": spec["author"],
            "epoch": commit_epoch,
            "message": spec["msg"],
            "service": spec["service"],
            "touched_paths": [
                {"target": f"[[CodePath/{old_p_id}]]", "change_kind": "RENAMED", "new_path": spec["new_path"]},
                f"[[CodePath/{new_p_id}]]",
            ],
            "changed_vars": [
                {"target": f"[[ConfigVar/{spec['old_var']}]]", "new_name": spec["new_var"]},
                f"[[ConfigVar/{spec['new_var']}]]",
            ],
        })

        # Drifted Runbook (frozen BEFORE breaking commit!)
        _write_md(
            "Runbook",
            spec["runbook"],
            {
                "type": "Runbook",
                "name": spec["runbook"],
                "title": spec["title"],
                "drift_status": "DRIFTED",
                "severity": "critical",
                "last_verified_epoch": commit_epoch - 5000,
                "GUARDS": [f"[[Service/{spec['service']}]]"],
                "REFERENCES_PATH": [f"[[CodePath/{old_p_id}]]"],
                "REFERENCES_VAR": [f"[[ConfigVar/{spec['old_var']}]]"],
            },
            _render_rich_runbook_body(
                title=spec["title"],
                service=spec["service"],
                keywords=spec["keywords"],
                cfg_var=spec["old_var"],
                code_path=spec["old_path"],
                status="DRIFTED",
            ),
        )

    # Storm-causing commits (each storm occurs in its own distinct incident window)
    for idx, storm in enumerate(ALERT_STORMS):
        storm_epoch = BASE_EPOCH + idx * 20000
        c_epoch = storm_epoch - 600
        var_name = storm["breaking_var"]
        if var_name not in seen_vars:
            seen_vars.add(var_name)
            _write_md(
                "ConfigVar",
                var_name,
                {"type": "ConfigVar", "name": var_name, "active_at_head": True, "breaking": False, "replaced_by": ""},
                f"Active config key `{var_name}`.",
            )
        all_commits.append({
            "sha": storm["root_commit"],
            "author": storm["commit_author"],
            "epoch": c_epoch,
            "message": storm["commit_msg"],
            "service": storm["root_service"],
            "touched_paths": [],
            "changed_vars": [f"[[ConfigVar/{var_name}]]"],
        })

    # Write 56 VERIFIED Runbooks (16 paired directly to DRIFT_SPECS + 40 across remaining services)
    verified_runbooks: list[dict[str, Any]] = []
    for idx, spec in enumerate(DRIFT_SPECS):
        rb_name = spec["runbook"].replace("-legacy", "-v2").replace("-v1", "-v2")
        if rb_name == spec["runbook"]:
            rb_name = f"{spec['runbook']}-v2"
        new_p_id = f"cp-{_slug(spec['new_path'])}"
        title = spec["title"].replace("(Legacy Knex Config)", "(Patroni / PgBouncer v2)").replace("(Legacy Client)", "(Valkey v2)").replace("(Legacy)", "(Fencing Lock v2)").replace("(Legacy CA)", "(SPIFFE SVID v2)").replace("(Pre-v2 Keyset)", "(OIDC Keyset v2)").replace("(Static Config)", "(xDS Control Plane v2)").replace(" (v1)", " (v2)")
        if title == spec["title"]:
            title = f"{spec['title']} (Current v2)"
        body = _render_rich_runbook_body(
            title=title,
            service=spec["service"],
            keywords=spec["keywords"],
            cfg_var=spec["new_var"],
            code_path=spec["new_path"],
            status="VERIFIED",
        )
        _write_md(
            "Runbook",
            rb_name,
            {
                "type": "Runbook",
                "name": rb_name,
                "title": title,
                "drift_status": "VERIFIED",
                "severity": "critical",
                "last_verified_epoch": BASE_EPOCH - 100,
                "GUARDS": [f"[[Service/{spec['service']}]]"],
                "REFERENCES_PATH": [f"[[CodePath/{new_p_id}]]"],
                "REFERENCES_VAR": [f"[[ConfigVar/{spec['new_var']}]]"],
            },
            body,
        )
        verified_runbooks.append({"name": rb_name, "service": spec["service"], "title": title, "keywords": spec["keywords"]})

    # Additional 40 VERIFIED runbooks covering every remaining service & operational failure mode
    extra_templates = [
        ("rb-risk-scorer-cpu-throttle-v2", "risk-ml-scorer", "Risk ML Scorer CPU CFS Throttling & FP32 Fallback", "cpu cgroup throttle inference latency grpc timeout risk ml scorer onnx"),
        ("rb-cart-hydration-fallback-v2", "cart-state-svc", "Cart State Graceful Degradation & Valkey Read Fallback", "cart hydration timeout valkey fallback checkout latency"),
        ("rb-catalog-read-replica-lag-v2", "catalog-service", "Catalog Service Replica Lag & Stale Cache Shield", "catalog replica lag sql read fallback stale product price"),
        ("rb-graphql-partial-circuit-v2", "graphql-federator", "GraphQL Federator Subgraph Circuit Isolation", "graphql subgraph partial failure circuit isolation timeout"),
        ("rb-web-storefront-502-drain-v2", "web-storefront", "Web Storefront 502 Pod Drain & Keepalive Reset", "storefront 502 bad gateway keepalive upstream reset"),
        ("rb-mobile-bff-token-retry-v2", "mobile-bff", "Mobile BFF OIDC Token Refresh & APNs Backoff", "mobile bff oidc bearer token refresh apns backoff"),
        ("rb-billing-reconciler-batch-v2", "billing-reconciler", "Billing Reconciler WAL Lock & Batch Window Split", "billing reconciler settlement batch lock timeout"),
        ("rb-merchant-payout-freeze-v2", "merchant-settlement", "Merchant Settlement Payout Queue Pause & Ledger Audit", "merchant settlement payout queue ledger commit stall"),
        ("rb-search-indexer-backpressure-v2", "search-indexer", "Search Indexer Kafka Lag & Bulk Queue Throttle", "search indexer kafka lag bulk mapping elasticsearch opensearch"),
        ("rb-warehouse-sync-replay-v2", "warehouse-sync", "Warehouse Sync DLQ Replay & Consumer Rebalance Recovery", "warehouse sync fulfillment dlq replay consumer rebalance"),
        ("rb-notification-ses-bounce-v2", "notification-router", "Notification Router SES Throttle & Priority Queue Split", "notification router email ses bounce delay kafka"),
        ("rb-email-ses-quota-v2", "email-ses-worker", "Email SES Worker Rate Limit & OTLP Backoff", "email ses smtp rate limit otlp exporter backoff"),
        ("rb-push-apns-http2-v2", "push-apns-worker", "APNs HTTP/2 Stream Reset & Telemetry Drop Guard", "push apns http2 rst_stream telemetry exporter"),
        ("rb-audit-trail-s3-flush-v2", "audit-trail-sink", "Audit Trail Sink Kafka Partition Lag & S3 Flush", "audit trail sink kafka partition lag compliance"),
        ("rb-metrics-cardinality-drop-v2", "metrics-aggregator", "Prometheus Series Cardinality Relabel Drop Rule", "metrics aggregator prometheus cardinality oom relabel"),
        ("rb-tax-compliance-cache-v2", "tax-compliance-svc", "Tax Compliance Jurisdiction Cache & OTLP Fallback", "tax compliance nexus calculation cache otlp span"),
        ("rb-pricing-promo-heap-v2", "pricing-promotion-svc", "Pricing Promotion Rule Engine Heap GC Tuning", "pricing promotion gc pause heap rss memory leak"),
        ("rb-invoice-pdf-worker-v2", "invoice-renderer", "Invoice Renderer Worker Timeout & Pool Reset", "invoice pdf renderer timeout memory queue"),
        ("rb-cdn-purge-storm-v2", "cdn-purger", "CDN Purger Invalidation Storm & Rate Cap", "cdn purge cache invalidation stale edge burst"),
        ("rb-feature-flag-poll-v2", "feature-flag-svc", "Feature Flag Service Cold Snapshot Fallback", "feature flag rollout targeting snapshot fallback cache"),
    ]
    # Add 20 more service-specific operational runbooks on services without a dedicated v2 storm runbook
    occupied = {s["root_service"] for s in ALERT_STORMS} | {d["service"] for d in DRIFT_SPECS}
    unoccupied = [s for s in SERVICES if s["name"] not in occupied]
    for i in range(20):
        svc = unoccupied[i % len(unoccupied)]
        extra_templates.append((
            f"rb-{svc['name']}-health-probe-{i + 1:02d}",
            svc["name"],
            f"{svc['name'].replace('-', ' ').title()} Readiness Probe & Heap Guard #{i + 1}",
            f"{svc['name']} readiness probe liveness http 503 thread saturation memory",
        ))

    for rb_name, svc_name, title, kw in extra_templates:
        p_path = f"src/{svc_name.replace('-', '_')}/service.ts"
        p_id = f"cp-{_slug(p_path)}"
        if p_id not in seen_paths:
            seen_paths.add(p_id)
            _write_md(
                "CodePath",
                p_id,
                {"type": "CodePath", "name": p_id, "path": p_path, "exists_at_head": True, "replaced_by": ""},
                f"Active service entrypoint `{p_path}`.",
            )
        v_name = f"{svc_name.upper().replace('-', '_')}_TIMEOUT_MS"
        if v_name not in seen_vars:
            seen_vars.add(v_name)
            _write_md(
                "ConfigVar",
                v_name,
                {"type": "ConfigVar", "name": v_name, "active_at_head": True, "breaking": False, "replaced_by": ""},
                f"Active timeout variable `{v_name}`.",
            )
        _write_md(
            "Runbook",
            rb_name,
            {
                "type": "Runbook",
                "name": rb_name,
                "title": title,
                "drift_status": "VERIFIED",
                "severity": "high",
                "last_verified_epoch": BASE_EPOCH - 100,
                "GUARDS": [f"[[Service/{svc_name}]]"],
                "REFERENCES_PATH": [f"[[CodePath/{p_id}]]"],
                "REFERENCES_VAR": [f"[[ConfigVar/{v_name}]]"],
            },
            _render_rich_runbook_body(
                title=title,
                service=svc_name,
                keywords=kw,
                cfg_var=v_name,
                code_path=p_path,
                status="VERIFIED",
            ),
        )
        verified_runbooks.append({"name": rb_name, "service": svc_name, "title": title, "keywords": kw})

    # Pad commits up to 120 realistic commits across services
    while len(all_commits) < 120:
        idx = len(all_commits)
        svc = SERVICES[idx % len(SERVICES)]
        sha = hashlib.sha1(f"commit-{idx}-{svc['name']}".encode()).hexdigest()[:7]
        all_commits.append({
            "sha": f"c{sha[:6]}",
            "author": ["m.chen", "d.okafor", "r.iyer", "a.kowalski", "s.patel", "k.tanaka"][idx % 6],
            "epoch": BASE_EPOCH - 90000 + idx * 500,
            "message": f"chore({svc['name']}): routine dependency bump and telemetry span tag #{idx}",
            "service": svc["name"],
            "touched_paths": [],
            "changed_vars": [],
        })

    for c in all_commits:
        fm = {
            "type": "Commit",
            "name": c["sha"],
            "sha": c["sha"],
            "author": c["author"],
            "epoch": c["epoch"],
            "message": c["message"],
            "DEPLOYED_TO": [f"[[Service/{c['service']}]]"],
        }
        if c["touched_paths"]:
            fm["TOUCHED_PATH"] = c["touched_paths"]
        if c["changed_vars"]:
            fm["CHANGED_VAR"] = c["changed_vars"]
        _write_md("Commit", c["sha"], fm, f"Commit `{c['sha']}` by `{c['author']}` on `{c['service']}`: {c['message']}")

    # 4. Historical Incidents (40)
    for i in range(40):
        rb = verified_runbooks[i % len(verified_runbooks)]
        commit = all_commits[(i * 3) % len(all_commits)]
        inc_name = f"inc-2026-{i + 1:03d}"
        _write_md(
            "Incident",
            inc_name,
            {
                "type": "Incident",
                "name": inc_name,
                "title": f"Postmortem {inc_name}: {rb['service']} degradation",
                "severity": "critical" if i < 16 else "high",
                "mttr_minutes": 11 + (i * 7) % 34,
                "epoch": BASE_EPOCH - 200000 + i * 3600,
                "CAUSED_BY": [f"[[Commit/{commit['sha']}]]"],
                "RESOLVED_WITH": [f"[[Runbook/{rb['name']}]]"],
                "IMPACTED_SERVICE": [f"[[Service/{rb['service']}]]"],
            },
            f"## Postmortem {inc_name}\n\n"
            f"Root cause traced to `{commit['sha']}` on `{rb['service']}`. "
            f"Resolved safely using `{rb['name']}` ({rb['keywords']}).",
        )

    # 5. Alerts across the 10 Multi-Service Alert Storms
    for idx, storm in enumerate(ALERT_STORMS):
        wid = storm["window_id"]
        storm_epoch = BASE_EPOCH + idx * 20000
        for svc_name, symptom, occ, sev in storm["alerts"]:
            fp = hashlib.sha256(f"{wid}:{svc_name}:{symptom.lower()}".encode()).hexdigest()[:16]
            aname = f"alert-{wid}-{svc_name}"
            _write_md(
                "Alert",
                aname,
                {
                    "type": "Alert",
                    "name": aname,
                    "window_id": wid,
                    "fingerprint": fp,
                    "symptom": symptom,
                    "severity": sev,
                    "source": "pagerduty",
                    "occurrence_count": occ,
                    "epoch": storm_epoch,
                    "FIRED_ON": [f"[[Service/{svc_name}]]"],
                },
                f"Alert on `{svc_name}` ({occ} occurrences): {symptom}",
            )

    # 6. Build 120 held-out benchmark evaluation cases across 4 categories (30 each):
    #    alert_storm (30), drifted_runbook_trap (30), stacktrace_and_trace (30), adversarial_ambiguous (30)
    bench_cases: list[dict[str, Any]] = []

    # Tier 1: 30 alert_storm cases (10 full storms + 20 partial/noisy symptom queries)
    for storm in ALERT_STORMS:
        bench_cases.append({
            "case_id": f"bench-{storm['window_id']}",
            "kind": "alert_storm",
            "window_id": storm["window_id"],
            "query": f"{storm['title']} " + " ".join(a[1] for a in storm["alerts"][:3]),
            "expected_root_service": storm["root_service"],
            "expected_runbook": storm["verified_runbook"],
            "trap_runbook": storm["trap_drifted"],
        })
    for idx in range(20):
        storm = ALERT_STORMS[idx % len(ALERT_STORMS)]
        noisy_sym = storm["alerts"][idx % len(storm["alerts"])][1]
        bench_cases.append({
            "case_id": f"bench-storm-partial-{idx + 1:02d}",
            "kind": "alert_storm",
            "window_id": storm["window_id"],
            "query": f"Pager burst in {storm['alerts'][0][0]}: {noisy_sym}",
            "expected_root_service": storm["root_service"],
            "expected_runbook": storm["verified_runbook"],
            "trap_runbook": storm["trap_drifted"],
        })

    # Tier 2: 30 drifted_runbook_trap cases (16 direct legacy var traps + 14 legacy path/error traps)
    for idx, spec in enumerate(DRIFT_SPECS):
        v2_name = spec["runbook"].replace("-legacy", "-v2").replace("-v1", "-v2")
        if v2_name == spec["runbook"]:
            v2_name = f"{spec['runbook']}-v2"
        bench_cases.append({
            "case_id": f"bench-drift-{idx + 1:02d}",
            "kind": "drifted_runbook_trap",
            "window_id": None,
            "service_hint": spec["service"],
            "query": f"Outage on {spec['service']}: {spec['keywords']} referencing {spec['old_var']} or {spec['old_path']}",
            "expected_root_service": spec["service"],
            "expected_runbook": v2_name,
            "trap_runbook": spec["runbook"],
        })
    for idx in range(14):
        spec = DRIFT_SPECS[idx]
        v2_name = spec["runbook"].replace("-legacy", "-v2").replace("-v1", "-v2")
        if v2_name == spec["runbook"]:
            v2_name = f"{spec['runbook']}-v2"
        bench_cases.append({
            "case_id": f"bench-drift-var-{idx + 1:02d}",
            "kind": "drifted_runbook_trap",
            "window_id": None,
            "service_hint": spec["service"],
            "query": f"Old dashboard alert mentions {spec['old_var']} inside {spec['old_path']} during {spec['service']} incident",
            "expected_root_service": spec["service"],
            "expected_runbook": v2_name,
            "trap_runbook": spec["runbook"],
        })

    # Tier 3: 30 stacktrace_and_trace cases (CodePath -> Commit -> Service -> Verified Runbook)
    for idx in range(30):
        if idx < len(DRIFT_SPECS):
            spec = DRIFT_SPECS[idx]
            v2_name = spec["runbook"].replace("-legacy", "-v2").replace("-v1", "-v2")
            if v2_name == spec["runbook"]:
                v2_name = f"{spec['runbook']}-v2"
            code_path = spec["new_path"]
            svc_name = spec["service"]
            rb_name = v2_name
            kw = spec["keywords"]
        else:
            rb_name, svc_name, _title, kw = extra_templates[(idx - len(DRIFT_SPECS)) % len(extra_templates)]
            code_path = f"src/{svc_name.replace('-', '_')}/service.ts"
        bench_cases.append({
            "case_id": f"bench-trace-{idx + 1:02d}",
            "kind": "stacktrace_and_trace",
            "window_id": None,
            "service_hint": svc_name,
            "frame_path": code_path,
            "query": f"Unhandled exception at {code_path}:104 in {svc_name}: {kw}",
            "expected_root_service": svc_name,
            "expected_runbook": rb_name,
            "trap_runbook": None,
        })

    # Tier 4: 30 adversarial_ambiguous cases (no explicit service_hint or overlapping cross-tier wording!)
    # Includes genuinely ambiguous generic symptoms so benchmark reflects realistic ~91-95% precision ceiling.
    ambiguous_prompts = [
        ("HTTP 504 timeout at checkout confirm without pool error string", "checkout-orchestrator", "rb-checkout-threadpool-v2"),
        ("Elevated 502 responses on storefront after upstream deploy", "web-storefront", "rb-web-storefront-502-drain-v2"),
        ("Intermittent 401 unauthorized bearer failure on mobile gateway", "jwks-rotator", "rb-jwks-rotation-cache-v2"),
        ("Slow order writes and lock contention across settlement jobs", "ledger-writer", "rb-ledger-migration-lock-v2"),
        ("Event stream consumer offset commit stall on fulfillment", "kafka-event-bus", "rb-kafka-consumer-rebalance-v2"),
        ("High latency on cart hydration and rate limiter fallback", "session-redis", "rb-redis-cluster-timeout-v2"),
    ]
    for idx in range(30):
        if idx < 24:
            rb_name, svc_name, _title, kw = extra_templates[idx % len(extra_templates)]
            # Deliberately drop service_hint on half of them to test pure symptom+graph discrimination
            use_hint = svc_name if idx % 2 == 0 else ""
            bench_cases.append({
                "case_id": f"bench-adv-{idx + 1:02d}",
                "kind": "adversarial_ambiguous",
                "window_id": None,
                "service_hint": use_hint,
                "query": f"Degraded SLA alert: {kw}",
                "expected_root_service": svc_name,
                "expected_runbook": rb_name,
                "trap_runbook": None,
            })
        else:
            q_text, svc_name, rb_name = ambiguous_prompts[idx - 24]
            bench_cases.append({
                "case_id": f"bench-adv-{idx + 1:02d}",
                "kind": "adversarial_ambiguous",
                "window_id": None,
                "service_hint": "",
                "query": q_text,
                "expected_root_service": svc_name,
                "expected_runbook": rb_name,
                "trap_runbook": None,
            })
    BENCH_CASES_PATH.write_text(json.dumps(bench_cases, indent=2), encoding="utf-8")

    return {"storms": len(ALERT_STORMS), "drift_specs": len(DRIFT_SPECS), "bench_cases": len(bench_cases)}


def _compile_rl_and_indexes() -> dict[str, Any]:
    """Clone vault/ to data/opsvault.rl, build embeddings + VECTOR/FULLTEXT indexes, and export WASM seed."""
    if RL_PATH.exists():
        RL_PATH.unlink()

    relate_bin = shutil.which("relate") or str(Path.home() / ".local" / "bin" / "relate")
    proc = subprocess.run(
        [relate_bin, "clone", str(VAULT_DIR), str(RL_PATH), "--to-snapshot-format", "parquet"],
        capture_output=True,
        text=True,
        check=True,
    )

    import relate

    conn = relate.connect(str(RL_PATH))
    try:
        # Attach deterministic 64-dim embeddings to every Runbook & Incident
        vec_cache: dict[tuple[str, str], list[float]] = {}
        runbooks = [dict(r) for r in conn.execute("MATCH (r:Runbook) RETURN r.name AS name, r.title AS title, r.body AS body")]
        for rb in runbooks:
            text = f"{rb.get('title', '')} {rb.get('body', '')}"
            vec = embed_text(text)
            vec_cache[("Runbook", str(rb["name"]))] = vec
            conn.execute(
                f"MATCH (r:Runbook {{name: $name}}) SET r.embedding = vector($vec, {EMBEDDING_DIM}, FLOAT32)",
                {"name": rb["name"], "vec": vec},
            ).consume()

        incidents = [dict(r) for r in conn.execute("MATCH (i:Incident) RETURN i.name AS name, i.title AS title, i.body AS body")]
        for inc in incidents:
            text = f"{inc.get('title', '')} {inc.get('body', '')}"
            vec = embed_text(text)
            vec_cache[("Incident", str(inc["name"]))] = vec
            conn.execute(
                f"MATCH (i:Incident {{name: $name}}) SET i.embedding = vector($vec, {EMBEDDING_DIM}, FLOAT32)",
                {"name": inc["name"], "vec": vec},
            ).consume()

        # Create native VECTOR INDEXes with pre-filterable metadata columns + FULLTEXT INDEX
        conn.execute("CREATE VECTOR INDEX runbook_embed IF NOT EXISTS FOR (r:Runbook) ON r.embedding WITH [r.drift_status, r.severity]").consume()
        conn.execute("CREATE VECTOR INDEX incident_embed IF NOT EXISTS FOR (i:Incident) ON i.embedding WITH [i.severity]").consume()
        conn.execute("CREATE FULLTEXT INDEX runbook_fts IF NOT EXISTS FOR (r:Runbook) ON EACH [r.title, r.body]").consume()

        counts = [
            dict(r)
            for r in conn.execute("MATCH (n) RETURN labels(n)[0] AS label, count(*) AS cnt ORDER BY cnt DESC")
        ]
        rels = [
            dict(r)
            for r in conn.execute("MATCH ()-[r]->() RETURN type(r) AS rel, count(*) AS cnt ORDER BY cnt DESC")
        ]

        # Build compact browser WASM seed JSON so web/ loads the identical graph in < 100ms
        nodes_export: dict[str, list[dict[str, Any]]] = {}
        for lbl in ("Service", "Runbook", "CodePath", "ConfigVar", "Commit", "Incident", "Alert"):
            rows = [dict(r) for r in conn.execute(f"MATCH (n:{lbl}) RETURN properties(n) AS props")]
            cleaned_nodes = []
            for row in rows:
                props = dict(row["props"])
                if "embedding" in props and props["embedding"] is not None:
                    cached = vec_cache.get((lbl, str(props.get("name", ""))))
                    props["embedding"] = [round(x, 5) for x in cached] if cached else None
                cleaned_nodes.append(props)
            nodes_export[lbl] = cleaned_nodes

        edges_export = [
            dict(r)
            for r in conn.execute(
                """
                MATCH (a)-[r]->(b)
                RETURN labels(a)[0] AS from_label, a.name AS from_name,
                       type(r) AS rel_type,
                       labels(b)[0] AS to_label, b.name AS to_name,
                       properties(r) AS props
                """
            )
        ]

        sample_payloads: dict[str, Any] = {}
        payload_dir = ROOT / "examples" / "payloads"
        if payload_dir.is_dir():
            for pfile in sorted(payload_dir.glob("*.json")):
                sample_payloads[pfile.stem] = json.loads(pfile.read_text(encoding="utf-8"))

        seed_bundle = {
            "meta": {
                "generated_by": "scripts/build_store.py",
                "embedding_dim": EMBEDDING_DIM,
                "node_counts": counts,
                "rel_counts": rels,
            },
            "nodes": nodes_export,
            "edges": edges_export,
            "storms": [
                {
                    "window_id": s["window_id"],
                    "title": s["title"],
                    "root_service": s["root_service"],
                    "root_commit": s["root_commit"],
                    "verified_runbook": s["verified_runbook"],
                    "trap_drifted": s["trap_drifted"],
                }
                for s in ALERT_STORMS
            ],
            "sample_payloads": sample_payloads,
        }
        WEB_SEED_PATH.write_text(json.dumps(seed_bundle, separators=(",", ":")), encoding="utf-8")
    finally:
        conn.close()

    # Embed ADR-0649 ontology.yaml directly inside data/opsvault.rl (preview='ontology')
    ontology_yaml_text = (VAULT_DIR / "ontology.yaml").read_text(encoding="utf-8")
    ont_conn = relate.connect(str(RL_PATH), preview="ontology")
    try:
        ont_conn.execute("CALL db.ontology.set($yaml)", {"yaml": ontology_yaml_text}).consume()
    finally:
        ont_conn.close()

    return {
        "clone_stdout": proc.stdout.strip(),
        "rl_bytes": RL_PATH.stat().st_size,
        "wasm_seed_bytes": WEB_SEED_PATH.stat().st_size,
        "node_counts": counts,
        "rel_counts": rels,
    }


if __name__ == "__main__":
    meta = _generate_vault_and_metadata()
    compiled = _compile_rl_and_indexes()
    print(json.dumps({"generated": meta, "compiled": compiled}, indent=2))
