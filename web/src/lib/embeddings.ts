export const EMBEDDING_DIM = 64;

const DOMAIN_AXES: readonly (readonly string[])[] = [
  ['postgres', 'pg_stat_activity', 'pgbouncer', 'connection', 'pool', 'max_connections', 'idle', 'sql', 'knex', 'prisma'],
  ['redis', 'valkey', 'eviction', 'oom', 'maxmemory', 'cache', 'session', 'ttl', 'resp'],
  ['tls', 'mtls', 'certificate', 'x509', 'ssl', 'handshake', 'expired', 'ca', 'pkcs'],
  ['jwt', 'jwks', 'auth', 'token', 'signature', 'oauth', 'oidc', 'keyset', '401', 'unauthorized'],
  ['kafka', 'consumer', 'lag', 'partition', 'rebalance', 'offset', 'broker', 'dlq', 'topic'],
  ['envoy', 'gateway', 'upstream', '502', '503', '504', 'circuit', 'ingress', 'proxy', 'timeout'],
  ['oomkilled', 'memory', 'heap', 'cgroup', 'gc', 'rss', 'leak', 'swap', '137'],
  ['dns', 'coredns', 'nxdomain', 'servfail', 'lookup', 'resolv', 'conntrack'],
  ['payment', 'stripe', 'psp', 'idempotency', 'charge', 'settlement', 'ledger', 'double'],
  ['webhook', 'retry', 'backoff', 'delivery', 'hmac', 'callback', '429'],
  ['disk', 'wal', 'iops', 'filesystem', 'nvme', 'enospc', 'checkpoint', 'fsync'],
  ['cpu', 'throttle', 'thread', 'eventloop', 'uv_threadpool', 'saturation', 'load'],
  ['ratelimit', 'throttle', '429', 'quota', 'burst', 'bucket', 'token_bucket'],
  ['migration', 'alter', 'lock', 'deadlock', 'exclusive', 'schema', 'flyway', 'alembic'],
  ['grpc', 'protobuf', 'deadline', 'unavailable', 'http2', 'stream', 'rst_stream'],
  ['search', 'elasticsearch', 'opensearch', 'index', 'shard', 'mapping', 'bulk'],
  ['cdn', 'purge', 'stale', 'edge', 'cache_control', 'invalidation'],
  ['metrics', 'prometheus', 'otel', 'collector', 'scrape', 'cardinality', 'span'],
  ['feature', 'flag', 'rollout', 'config', 'override', 'targeting'],
  ['inventory', 'reservation', 'oversell', 'stock', 'warehouse', 'allocator'],
  ['fraud', 'scoring', 'model', 'inference', 'latency', 'feature_store'],
  ['outbox', 'relay', 'cdc', 'debezium', 'replication', 'slot'],
  ['email', 'ses', 'smtp', 'bounce', 'notification', 'apns', 'push'],
  ['rollback', 'deploy', 'canary', 'helm', 'kubectl', 'rollout', 'image'],
];

const TEXT_ENCODER = new TextEncoder();

export function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  const bytes = TEXT_ENCODER.encode(text);
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function embedText(text: string): number[] {
  const vec = new Array<number>(EMBEDDING_DIM).fill(0);
  const tokens = text.toLowerCase().match(/[a-z0-9_]+/g) ?? [];
  if (tokens.length === 0) {
    vec[0] = 1;
    return vec;
  }

  // 1. Domain axes (dims 0..23)
  for (let idx = 0; idx < DOMAIN_AXES.length; idx++) {
    const keywords = DOMAIN_AXES[idx];
    let hits = 0;
    for (let t = 0; t < tokens.length; t++) {
      const tok = tokens[t];
      if (keywords.includes(tok) || keywords.some((k) => k.length >= 4 && tok.includes(k))) {
        hits++;
      }
    }
    if (hits > 0) {
      vec[idx] += 2.2 * Math.log1p(hits);
    }
  }

  // 2. Signed 32-bit FNV-1a feature-hashing over unigrams & bigrams into dims 24..63
  const hashSpan = EMBEDDING_DIM - DOMAIN_AXES.length;
  const features: string[] = [...tokens];
  for (let i = 0; i < tokens.length - 1; i++) {
    features.push(`${tokens[i]}_${tokens[i + 1]}`);
  }
  for (let i = 0; i < features.length; i++) {
    const feat = features[i];
    const h = fnv1a32(feat);
    const bucket = DOMAIN_AXES.length + (h % hashSpan);
    const sign = ((h >>> 8) & 1) === 0 ? 1.0 : -1.0;
    const weight = feat.includes('_') ? 0.65 : feat.length > 5 ? 1.035 : 0.9;
    vec[bucket] += sign * weight;
  }

  const norm = Math.sqrt(vec.reduce((acc, x) => acc + x * x, 0)) || 1.0;
  return vec.map((x) => Number((x / norm).toFixed(6)));
}
